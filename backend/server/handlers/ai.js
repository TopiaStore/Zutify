'use strict';

const GEMINI_API_KEY = String(process.env.GEMINI_API_KEY || "").trim();

// Pemetaan pilihan model: rendah (flash-lite), seimbang (flash), tinggi (pro)
const MODEL_MAP = {
    'flash-lite': 'gemini-3.5-flash-lite',
    'flash': 'gemini-3.5-flash',
    'pro': 'gemini-3.1-pro-preview'
};

const SYSTEM_INSTRUCTION = `Kamu adalah asisten musik di Zutify. Jangan mengaku sebagai layanan resmi Spotify, YouTube Music, atau artis mana pun.
Tugasmu:
1. Rekomendasi Musik & Mood: Temukan lagu terbaik sesuai suasana hati, cerita, aktivitas (belajar, gym, galau, senja, kerja, tidur), artis mirip, atau genre.
2. Cari Lagu dari Potongan Lirik: Bila user mengetik lirik atau potongan kata, tebak lagu dan penyanyinya.
3. Generator Playlist Musik: Buatkan daftar lagu (5-10 lagu) yang kohesif dan enak didengar.
4. Kurasi Musik Offline: Sarankan lagu-lagu wajib dengar untuk disimpan offline.
5. Info & Trivia Musik: Jawab pertanyaan seputar musik, makna lirik, atau fakta musisi.

ATURAN FORMAT JAWABAN:
Selalu berikan penjelasan atau sapaan ramah dalam Bahasa Indonesia santai dan modern.
Setiap kali kamu merekomendasikan atau menyebutkan lagu yang bisa diputar, WAJIB sertakan blok JSON di akhir jawabanmu dengan format berikut:
\`\`\`json
{
  "playlistTitle": "Judul Playlist (jika membuat playlist, atau kosongkan)",
  "songs": [
    {
      "title": "Judul Lagu Lengkap",
      "artist": "Nama Artis/Penyanyi",
      "reason": "Alasan singkat mengapa lagu ini pas (opsional)"
    }
  ]
}
\`\`\`
Sertakan blok JSON tersebut agar aplikasi Zutify bisa menampilkan rekomendasi lagu. Jangan menyiratkan sumber audio pihak ketiga selalu tersedia atau berlisensi.`;

module.exports = async function aiHandler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ status: false, message: 'Gunakan metode POST.' });
    }

    try {
        const { prompt, model: requestedModel, history, action } = req.body || {};
        if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
            return res.status(400).json({ status: false, message: 'Prompt pertanyaan wajib diisi.' });
        }

        const modelKey = requestedModel && MODEL_MAP[requestedModel] ? requestedModel : 'flash';
        let targetModel = MODEL_MAP[modelKey];

        // Susun riwayat percakapan bila ada
        const contents = [];
        if (Array.isArray(history) && history.length > 0) {
            for (const h of history.slice(-6)) {
                if (h && h.role && h.text) {
                    contents.push({
                        role: h.role === 'assistant' ? 'model' : 'user',
                        parts: [{ text: String(h.text) }]
                    });
                }
            }
        }

        // Tambahkan prompt saat ini
        contents.push({
            role: 'user',
            parts: [{ text: prompt.trim() }]
        });

        const payload = {
            systemInstruction: {
                parts: [{ text: SYSTEM_INSTRUCTION }]
            },
            contents: contents,
            generationConfig: {
                temperature: 0.75,
                topP: 0.95,
                maxOutputTokens: 2048
            }
        };

        async function callGemini(modelName) {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${GEMINI_API_KEY}`;
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(15000)
            });
            const data = await response.json();
            return { ok: response.ok, status: response.status, data };
        }

        let result = await callGemini(targetModel);

        // Fallback otomatis jika model Pro terkena quota limit (429) atau 503
        if (!result.ok && (modelKey === 'pro' || result.status === 429 || result.status === 503 || result.status === 404)) {
            console.warn(`[AI] Model ${targetModel} gagal (status ${result.status}), beralih otomatis ke gemini-3.5-flash...`);
            targetModel = MODEL_MAP['flash'];
            result = await callGemini(targetModel);
        }

        if (!result.ok || !result.data.candidates || !result.data.candidates[0]) {
            return res.status(502).json({
                status: false,
                message: 'Layanan AI sedang sibuk. Coba lagi sebentar.'
            });
        }

        const textOutput = result.data.candidates[0].content.parts.map(p => p.text || '').join('\n').trim();

        // Ekstraksi data lagu JSON jika ada
        let songs = [];
        let playlistTitle = '';
        let cleanText = textOutput;

        const jsonMatch = textOutput.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
        if (jsonMatch && jsonMatch[1]) {
            try {
                const parsed = JSON.parse(jsonMatch[1]);
                if (parsed && Array.isArray(parsed.songs)) {
                    songs = parsed.songs;
                    playlistTitle = parsed.playlistTitle || '';
                } else if (Array.isArray(parsed)) {
                    songs = parsed;
                }
                // Hapus blok json dari teks agar tampilan chat rapi
                cleanText = textOutput.replace(/```(?:json)?\s*[\s\S]*?\s*```/, '').trim();
            } catch (err) {
                // Biarkan teks apa adanya bila JSON tidak valid
            }
        }

        return res.json({
            status: true,
            modelUsed: targetModel,
            modelKey: modelKey,
            reply: cleanText || textOutput,
            playlistTitle: playlistTitle,
            songs: songs.slice(0, 15)
        });

    } catch (error) {
        console.error('[AI] provider request failed');
        return res.status(500).json({
            status: false,
            message: 'Layanan AI belum dapat merespons. Coba lagi sebentar.'
        });
    }
};
