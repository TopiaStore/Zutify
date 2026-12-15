import CombinedCardDialog from './CombinedCardDialog.jsx';

export default function SongCardDialog({ track, onClose, onNotify }) {
  return (
    <CombinedCardDialog
      track={track}
      defaultMode="song"
      onClose={onClose}
      onNotify={onNotify}
    />
  );
}
