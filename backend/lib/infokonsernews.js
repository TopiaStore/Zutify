'use strict';
// Zutify adaptation: fixed-origin, bounded public WordPress reads.
const cheerio = require('cheerio');
const MAX_JSON_BYTES = 3 * 1024 * 1024;

   
                                      
  
                     
                                             
                      
  
       
                                                 
                                                        
                                             
                                       
                                                                                                                    
                                                                            
                                      
                                      
  
                                                                            
                                           
                                             
  
                                    
                                                           
                                     
                                                 
   

const DEFAULT_BASE_URL = 'https://infokonsernews.com';
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_RETRIES = 3;
const DEFAULT_RETRY_DELAY_MS = 1000;
const DEFAULT_MAX_RETRY_DELAY_MS = 60000;
const DEFAULT_MIN_INTERVAL_MS = 350;

class InfoKonserError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'InfoKonserError';
    Object.assign(this, details);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toPositiveInteger(value, fallback, maximum = null) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) return fallback;
  if (maximum !== null) return Math.min(number, maximum);
  return number;
}

function decodeHtmlEntities(value) {
  return String(value ?? '')
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, code) => {
      const base = String(code).toLowerCase().startsWith('x') ? 16 : 10;
      const number = parseInt(String(code).replace(/^x/i, ''), base);
      return Number.isFinite(number)&&number>0&&number<=0x10ffff&&!(number>=0xd800&&number<=0xdfff)?String.fromCodePoint(number):'�';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function stripHtml(value) {
  const $ = cheerio.load(String(value ?? ''), null, false);
  $('script,style,iframe,object,svg').remove();
  $('br').replaceWith('\n');
  $('p,div,li,h1,h2,h3,h4,h5,h6,blockquote').append('\n');
  return $.root().text().replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function extractMediaUrls(html) {
  const source = String(html ?? '');
  const urls = [];
  const patterns = [
    /<img\b[^>]*?\bsrc=["']([^"']+)["']/gi,
    /<source\b[^>]*?\bsrc=["']([^"']+)["']/gi,
    /<video\b[^>]*?\bsrc=["']([^"']+)["']/gi,
    /<audio\b[^>]*?\bsrc=["']([^"']+)["']/gi,
    /<a\b[^>]*?\bhref=["'](https?:\/\/[^"']+\.(?:jpe?g|png|gif|webp|svg|mp4|webm|mov|mp3|wav|ogg|m4a)(?:\?[^"']*)?)["']/gi,
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source)) !== null) {
      urls.push(decodeHtmlEntities(match[1]));
    }
  }

  return unique(urls);
}

function parseRetryAfter(value) {
  if (!value) return null;

  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);

  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());

  return null;
}

function retryDelay(attempt, retryAfter, baseDelay, maxDelay) {
  if (retryAfter !== null) return Math.min(Math.max(retryAfter, baseDelay), maxDelay);
  const exponential = baseDelay * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(exponential + jitter, maxDelay);
}

function normalizeTerm(term, fallbackTaxonomy) {
  if (!term || typeof term !== 'object') return null;
  return {
    id: term.id ?? null,
    name: stripHtml(term.name ?? term.title?.rendered ?? ''),
    slug: term.slug ?? null,
    taxonomy: term.taxonomy ?? fallbackTaxonomy ?? null,
    link: term.link ?? null,
    count: term.count ?? null,
  };
}

function normalizeMedia(media) {
  if (!media || typeof media !== 'object') return null;

  const details = media.media_details || {};
  const sizes = {};
  for (const [name, item] of Object.entries(details.sizes || {})) {
    sizes[name] = {
      url: item.source_url ?? null,
      width: item.width ?? null,
      height: item.height ?? null,
      filesize: item.filesize ?? null,
      mimeType: item.mime_type ?? null,
    };
  }

  return {
    id: media.id ?? null,
    mediaType: media.media_type ?? null,
    mimeType: media.mime_type ?? null,
    title: stripHtml(media.title?.rendered ?? ''),
    altText: media.alt_text ?? '',
    caption: stripHtml(media.caption?.rendered ?? ''),
    sourceUrl: media.source_url ?? media.guid?.rendered ?? null,
    filename: media.filename ?? null,
    filesize: media.filesize ?? details.filesize ?? null,
    width: details.width ?? null,
    height: details.height ?? null,
    parentPostId: media.post ?? null,
    sizes,
  };
}

function normalizeSearchItem(item) {
  return {
    id: item.id ?? null,
    title: stripHtml(item.title ?? ''),
    url: item.url ?? null,
    type: item.type ?? null,
    subtype: item.subtype ?? null,
  };
}

function normalizePost(post) {
  if (!post || typeof post !== 'object') return post;

  const embedded = post._embedded || {};
  const embeddedAuthor = Array.isArray(embedded.author) ? embedded.author[0] : null;
  const embeddedFeaturedMedia = Array.isArray(embedded['wp:featuredmedia'])
    ? embedded['wp:featuredmedia'][0]
    : null;

  const embeddedTerms = Array.isArray(embedded['wp:term'])
    ? embedded['wp:term'].flatMap((group) => Array.isArray(group) ? group : [])
    : [];

  const categoryTerms = embeddedTerms
    .filter((term) => term.taxonomy === 'category')
    .map((term) => normalizeTerm(term, 'category'))
    .filter(Boolean);

  const tagTerms = embeddedTerms
    .filter((term) => term.taxonomy === 'post_tag')
    .map((term) => normalizeTerm(term, 'post_tag'))
    .filter(Boolean);

  const contentHtml = post.content?.rendered ?? '';
  const excerptHtml = post.excerpt?.rendered ?? '';

  return {
    id: post.id ?? null,
    type: post.type ?? 'post',
    status: post.status ?? null,
    title: stripHtml(post.title?.rendered ?? ''),
    slug: post.slug ?? null,
    url: post.link ?? null,
    date: post.date ?? null,
    dateGmt: post.date_gmt ?? null,
    modified: post.modified ?? null,
    modifiedGmt: post.modified_gmt ?? null,
    author: embeddedAuthor
      ? {
          id: embeddedAuthor.id ?? null,
          name: embeddedAuthor.name ?? null,
          slug: embeddedAuthor.slug ?? null,
          url: embeddedAuthor.link ?? null,
          avatar: embeddedAuthor.avatar_urls ?? {},
        }
      : post.author != null
        ? { id: post.author }
        : null,
    categoryIds: Array.isArray(post.categories) ? post.categories : [],
    tagIds: Array.isArray(post.tags) ? post.tags : [],
    categories: categoryTerms,
    tags: tagTerms,
    excerptHtml,
    excerpt: stripHtml(excerptHtml),
    contentHtml,
    content: stripHtml(contentHtml),
    featuredMedia: normalizeMedia(embeddedFeaturedMedia) ||
      (post.featured_media ? { id: post.featured_media } : null),
    mediaUrls: extractMediaUrls(contentHtml),
    commentStatus: post.comment_status ?? null,
    pingStatus: post.ping_status ?? null,
    source: post.link ?? null,
  };
}

class InfoKonserAPI {
  constructor(options = {}) {
    if (typeof fetch !== 'function') {
      throw new Error('Node.js 18 atau yang lebih baru diperlukan karena file ini memakai native fetch.');
    }

    this.baseUrl = DEFAULT_BASE_URL;
    if(options.baseUrl && String(options.baseUrl).replace(/\/+$/, '') !== DEFAULT_BASE_URL) throw new InfoKonserError('Sumber tidak diperbolehkan.', {code:'INVALID_DOMAIN'});
    this.timeoutMs = Math.min(15000,toPositiveInteger(options.timeoutMs, 8500));
    this.retries = Number.isInteger(options.retries) && options.retries >= 0
      ? Math.min(2,options.retries)
      : 1;
    this.retryDelayMs = toPositiveInteger(options.retryDelayMs, DEFAULT_RETRY_DELAY_MS);
    this.maxRetryDelayMs = toPositiveInteger(
      options.maxRetryDelayMs,
      DEFAULT_MAX_RETRY_DELAY_MS,
    );
    this.minIntervalMs = Number.isInteger(options.minIntervalMs) && options.minIntervalMs >= 0
      ? options.minIntervalMs
      : DEFAULT_MIN_INTERVAL_MS;
    this.userAgent = options.userAgent || 'InfoKonserNews-Node-Wrapper/1.0';
    this.lastRequestAt = 0;
  }

  async throttle() {
    const wait = this.minIntervalMs - (Date.now() - this.lastRequestAt);
    if (wait > 0) await sleep(wait);
  }

  buildUrl(path, params = {}) {
    const cleanPath = String(path).replace(/^\/+/, '');
    const url = new URL(cleanPath, `${this.baseUrl}/`);
    if(url.origin!==DEFAULT_BASE_URL||!url.pathname.startsWith('/wp-json/wp/v2/')||url.username||url.password)throw new InfoKonserError('Path sumber tidak valid.',{code:'INVALID_URL'});

    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;

      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== undefined && item !== null && item !== '') {
            url.searchParams.append(key, String(item));
          }
        }
      } else {
        url.searchParams.set(key, String(value));
      }
    }

    return url;
  }

  async request(path, params = {}, options = {}) {
    const method = 'GET';
    if(options.method && options.method!=='GET')throw new InfoKonserError('Hanya GET yang diperbolehkan.',{code:'INVALID_METHOD'});
    const url = this.buildUrl(path, params);
    const retryableStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);
    let lastError = null;

    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      await this.throttle();
      this.lastRequestAt = Date.now();

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        let sourceUrl = url;
        let response;
        for(let redirect=0;redirect<=2;redirect++){
        response = await fetch(sourceUrl, {
          method,
          headers: {
            Accept: 'application/json',
            'User-Agent': this.userAgent,
          },
          signal: controller.signal,
          redirect: 'manual',
        });
        if(![301,302,303,307,308].includes(response.status))break;
        const next=response.headers.get('location');
        if(response.body)await response.body.cancel();
        if(!next||redirect===2)throw new InfoKonserError('Redirect sumber tidak valid.',{code:'UPSTREAM_REDIRECT'});
        sourceUrl=new URL(next,sourceUrl);
        if(sourceUrl.origin!==DEFAULT_BASE_URL||!sourceUrl.pathname.startsWith('/wp-json/wp/v2/')||sourceUrl.username||sourceUrl.password)throw new InfoKonserError('Redirect sumber ditolak.',{code:'UPSTREAM_REDIRECT'});
        }
        if(Number(response.headers.get('content-length'))>MAX_JSON_BYTES){if(response.body)await response.body.cancel();throw new InfoKonserError('Response terlalu besar.',{code:'TOO_LARGE'});}
        if(!response.body)throw new InfoKonserError('Response kosong.',{code:'INVALID_JSON'});
        const reader=response.body.getReader(),chunks=[];let bytes=0;
        while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_JSON_BYTES){await reader.cancel();throw new InfoKonserError('Response terlalu besar.',{code:'TOO_LARGE'});}chunks.push(value);}
        const body=Buffer.concat(chunks).toString('utf8');
        clearTimeout(timeout);

        if (response.ok) {
          let data;
          try {
            data = body ? JSON.parse(body) : null;
          } catch (error) {
            throw new InfoKonserError('Response berhasil tetapi bukan JSON yang valid.', {
              code: 'INVALID_JSON',
              status: response.status,
              url: url.toString(),
              cause: error,
              body: body.slice(0, 500),
            });
          }

          const collection=/\/wp-json\/wp\/v2\/(posts|categories|media|search)\/?$/.test(new URL(url).pathname);
          if(collection&&!Array.isArray(data))throw new InfoKonserError('Struktur sumber berubah.',{code:'INVALID_JSON'});
          return {
            data,
            status: response.status,
            headers: response.headers,
            url: url.toString(),
          };
        }

        let errorPayload = null;
        try {
          errorPayload = body ? JSON.parse(body) : null;
        } catch (_) {
          // Response error Cloudflare/HTML tidak selalu berbentuk JSON.
        }

        const message = errorPayload?.message ||
          `HTTP ${response.status} ${response.statusText}`;

        lastError = new InfoKonserError(message, {
          code: errorPayload?.code || `HTTP_${response.status}`,
          status: response.status,
          url: url.toString(),
          body: body.slice(0, 1000),
        });

        if (!retryableStatuses.has(response.status) || attempt >= this.retries) {
          throw lastError;
        }

        const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
        await sleep(retryDelay(
          attempt,
          retryAfter,
          this.retryDelayMs,
          this.maxRetryDelayMs,
        ));
      } catch (error) {
        clearTimeout(timeout);

        if (error instanceof InfoKonserError && error.status && error.status >= 400) {
          if (error.status === 408 || error.status === 425 || error.status === 429 ||
              error.status === 500 || error.status === 502 || error.status === 503 ||
              error.status === 504) {
            if (attempt < this.retries) {
              // Error HTTP sudah menunggu di blok response di atas hanya jika tidak dilempar.
              // Untuk error yang dilempar dari parsing atau network, lanjutkan di bawah.
            }
          }
          throw error;
        }

        if (error?.name === 'AbortError') {
          lastError = new InfoKonserError(
            `Request timeout setelah ${this.timeoutMs} ms.`,
            { code: 'TIMEOUT', url: url.toString(), cause: error },
          );
        } else if (error instanceof InfoKonserError) {
          lastError = error;
        } else {
          lastError = new InfoKonserError(
            error?.message || 'Request gagal.',
            { code: 'NETWORK_ERROR', url: url.toString(), cause: error },
          );
        }

        if (attempt >= this.retries) throw lastError;

        await sleep(retryDelay(
          attempt,
          null,
          this.retryDelayMs,
          this.maxRetryDelayMs,
        ));
      }
    }

    throw lastError || new InfoKonserError('Request gagal tanpa detail tambahan.');
  }

  async listPosts(options = {}) {
    const page = toPositiveInteger(options.page, 1);
    const perPage = toPositiveInteger(options.perPage, 10, 100);
    const params = {
      page,
      per_page: perPage,
      order: options.order || 'desc',
      orderby: options.orderby || 'date',
    };

    if (options.search) params.search = options.search;
    if (options.categoryId !== undefined) params.categories = options.categoryId;
    if (options.authorId !== undefined) params.author = options.authorId;
    if (options.after) params.after = options.after;
    if (options.before) params.before = options.before;
    if (options.modifiedAfter) params.modified_after = options.modifiedAfter;
    if (options.modifiedBefore) params.modified_before = options.modifiedBefore;
    if (options.slug) params.slug = options.slug;
    if (options.include) params.include = options.include;
    if (options.exclude) params.exclude = options.exclude;
    if (options.embed !== false) params._embed = 1;

    const result = await this.request('wp-json/wp/v2/posts', params);
    const raw = options.raw === true;

    if (raw) return result.data;

    return {
      items: Array.isArray(result.data) ? result.data.map(normalizePost) : [],
      pagination: {
        page,
        perPage,
        total: result.headers.has('x-wp-total')?Number(result.headers.get('x-wp-total')):null,
        totalPages: result.headers.has('x-wp-totalpages')?Number(result.headers.get('x-wp-totalpages')):null,
      },
    };
  }

  async getPostById(id, options = {}) {
    if (!/^\d+$/.test(String(id))) {
      throw new InfoKonserError('ID artikel harus berupa angka.', { code: 'INVALID_ID' });
    }

    const params = options.embed === false ? {} : { _embed: 1 };
    const result = await this.request(`wp-json/wp/v2/posts/${encodeURIComponent(id)}`, params);
    return options.raw === true ? result.data : normalizePost(result.data);
  }

  async getPostBySlug(slug, options = {}) {
    const cleanSlug = String(slug || '').trim().replace(/^\/+|\/+$/g, '');
    if (!cleanSlug) throw new InfoKonserError('Slug artikel kosong.', { code: 'INVALID_SLUG' });

    const params = {
      slug: cleanSlug,
      ...(options.embed === false ? {} : { _embed: 1 }),
    };
    const result = await this.request('wp-json/wp/v2/posts', params);
    const post = Array.isArray(result.data) ? result.data[0] : null;

    if (!post) return null;
    return options.raw === true ? post : normalizePost(post);
  }

  async getPostByUrl(articleUrl, options = {}) {
    let parsed;
    try {
      parsed = new URL(articleUrl);
    } catch (error) {
      throw new InfoKonserError('URL artikel tidak valid.', {
        code: 'INVALID_URL',
        cause: error,
      });
    }

    if (parsed.hostname !== new URL(this.baseUrl).hostname) {
      throw new InfoKonserError('URL harus berasal dari domain infokonsernews.com.', {
        code: 'INVALID_DOMAIN',
      });
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    const slug = segments[segments.length - 1];
    if (!slug) throw new InfoKonserError('Slug tidak ditemukan dari URL artikel.', { code: 'INVALID_URL' });

    return this.getPostBySlug(decodeURIComponent(slug), options);
  }

  async search(keyword, options = {}) {
    const text = String(keyword || '').trim();
    if (!text) throw new InfoKonserError('Keyword pencarian kosong.', { code: 'EMPTY_SEARCH' });

    const page = toPositiveInteger(options.page, 1);
    const perPage = toPositiveInteger(options.perPage, 10, 100);
    const params = {
      search: text,
      page,
      per_page: perPage,
    };

    if (options.type) params.type = options.type;
    if (options.subtype) params.subtype = options.subtype;

    const result = await this.request('wp-json/wp/v2/search', params);
    if (options.raw === true) return result.data;

    return {
      keyword: text,
      items: Array.isArray(result.data) ? result.data.map(normalizeSearchItem) : [],
      pagination: {
        page,
        perPage,
        total: result.headers.has('x-wp-total')?Number(result.headers.get('x-wp-total')):null,
        totalPages: result.headers.has('x-wp-totalpages')?Number(result.headers.get('x-wp-totalpages')):null,
      },
    };
  }

  async listCategories(options = {}) {
    const params = {
      page: toPositiveInteger(options.page, 1),
      per_page: toPositiveInteger(options.perPage, 100, 100),
      order: options.order || 'asc',
      orderby: options.orderby || 'name',
    };
    if (options.search) params.search = options.search;
    if (options.slug) params.slug = options.slug;

    const result = await this.request('wp-json/wp/v2/categories', params);
    if (options.raw === true) return result.data;

    return {
      items: Array.isArray(result.data)
        ? result.data.map((category) => ({
            id: category.id ?? null,
            name: category.name ?? null,
            slug: category.slug ?? null,
            count: category.count ?? 0,
            description: stripHtml(category.description ?? ''),
            parent: category.parent ?? 0,
            link: category.link ?? null,
          }))
        : [],
      pagination: {
        page: params.page,
        perPage: params.per_page,
        total: result.headers.has('x-wp-total')?Number(result.headers.get('x-wp-total')):null,
        totalPages: result.headers.has('x-wp-totalpages')?Number(result.headers.get('x-wp-totalpages')):null,
      },
    };
  }

  async getCategoryBySlug(slug, options = {}) {
    const result = await this.listCategories({ ...options, slug, perPage: 100 });
    const category = result.items?.[0];
    return category || null;
  }

  async listPostsByCategorySlug(categorySlug, options = {}) {
    const category = await this.getCategoryBySlug(categorySlug, { raw: false });
    if (!category) return options.raw === true ? [] : { items: [], pagination: null };

    return this.listPosts({
      ...options,
      categoryId: category.id,
    });
  }

  async listMedia(options = {}) {
    const params = {
      page: toPositiveInteger(options.page, 1),
      per_page: toPositiveInteger(options.perPage, 10, 100),
      order: options.order || 'desc',
      orderby: options.orderby || 'date',
    };

    if (options.parent !== undefined) params.parent = options.parent;
    if (options.search) params.search = options.search;
    if (options.mediaType) params.media_type = options.mediaType;

    const result = await this.request('wp-json/wp/v2/media', params);
    if (options.raw === true) return result.data;

    return {
      items: Array.isArray(result.data) ? result.data.map(normalizeMedia) : [],
      pagination: {
        page: params.page,
        perPage: params.per_page,
        total: result.headers.has('x-wp-total')?Number(result.headers.get('x-wp-total')):null,
        totalPages: result.headers.has('x-wp-totalpages')?Number(result.headers.get('x-wp-totalpages')):null,
      },
    };
  }
}

function parseCliArgs(argv) {
  const positional = [];
  const options = { raw: false };

  for (const argument of argv) {
    if (argument === '--raw') {
      options.raw = true;
    } else if (argument.startsWith('--page=')) {
      options.page = argument.slice('--page='.length);
    } else if (argument.startsWith('--per-page=')) {
      options.perPage = argument.slice('--per-page='.length);
    } else if (argument.startsWith('--timeout=')) {
      options.timeoutMs = argument.slice('--timeout='.length);
    } else if (argument.startsWith('--retries=')) {
      options.retries = Number(argument.slice('--retries='.length));
    } else {
      positional.push(argument);
    }
  }

  return { positional, options };
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function printHelp() {
  process.stdout.write(`
InfoKonserNews one-file scraper/API wrapper

Usage:
  node infokonsernews.js list [page] [perPage] [--raw]
  node infokonsernews.js info-konser [page] [perPage] [--raw]
  node infokonsernews.js search "keyword" [--raw]
  node infokonsernews.js detail <id|slug|url> [--raw]
  node infokonsernews.js categories [--raw]
  node infokonsernews.js media <postId> [--raw]

Options:
  --raw              Kembalikan response JSON WordPress tanpa normalisasi.
  --page=N           Nomor halaman.
  --per-page=N       Jumlah item, maksimum 100.
  --timeout=N        Timeout request dalam milidetik.
  --retries=N        Jumlah retry untuk timeout/HTTP 408/429/5xx.

Examples:
  node infokonsernews.js list 1 10
  node infokonsernews.js info-konser 1 10
  node infokonsernews.js search "festival"
  node infokonsernews.js detail 5942
  node infokonsernews.js categories
  node infokonsernews.js media 5942

`);
}

async function main() {
  const command = process.argv[2];
  const { positional, options } = parseCliArgs(process.argv.slice(3));

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  const api = new InfoKonserAPI(options);
  let result;

  switch (command) {
    case 'list': {
      const page = positional[0] || options.page || 1;
      const perPage = positional[1] || options.perPage || 10;
      result = await api.listPosts({ page, perPage, raw: options.raw });
      break;
    }

    case 'info-konser': {
      const page = positional[0] || options.page || 1;
      const perPage = positional[1] || options.perPage || 10;
      result = await api.listPostsByCategorySlug('info-konser', {
        page,
        perPage,
        raw: options.raw,
      });
      break;
    }

    case 'search': {
      const keyword = positional.join(' ').trim();
      result = await api.search(keyword, { raw: options.raw });
      break;
    }

    case 'detail': {
      const value = positional[0];
      if (!value) throw new InfoKonserError('Masukkan ID, slug, atau URL artikel.');

      if (/^\d+$/.test(value)) {
        result = await api.getPostById(value, { raw: options.raw });
      } else if (/^https?:\/\//i.test(value)) {
        result = await api.getPostByUrl(value, { raw: options.raw });
      } else {
        result = await api.getPostBySlug(value, { raw: options.raw });
      }

      if (!result) {
        throw new InfoKonserError('Artikel tidak ditemukan.', { code: 'NOT_FOUND' });
      }
      break;
    }

    case 'categories':
      result = await api.listCategories({ raw: options.raw });
      break;

    case 'media': {
      const postId = positional[0];
      if (!postId) throw new InfoKonserError('Masukkan ID artikel untuk mengambil media.');
      result = await api.listMedia({ parent: postId, raw: options.raw });
      break;
    }

    default:
      throw new InfoKonserError(`Command tidak dikenal: ${command}`);
  }

  printJson(result);
}

if (require.main === module) {
  main().catch((error) => {
    const output = {
      error: error.name || 'Error',
      message: error.message || 'Terjadi kesalahan.',
      code: error.code || null,
      status: error.status || null,
      url: error.url || null,
    };

    process.stderr.write(`${JSON.stringify(output, null, 2)}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  InfoKonserAPI,
  InfoKonserError,
  normalizePost,
  normalizeMedia,
  stripHtml,
  extractMediaUrls,
};
