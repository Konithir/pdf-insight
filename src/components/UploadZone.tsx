import { type DragEvent, useState } from 'react';

interface Props {
  compact: boolean;
  onFile: (file: File) => void;
}

export function UploadZone({ compact, onFile }: Props) {
  const [isOver, setIsOver] = useState(false);

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsOver(false);
    const [file] = event.dataTransfer.files;
    if (file) onFile(file);
  };

  return (
    <label
      className={`upload${compact ? ' upload--compact' : ''}${isOver ? ' upload--over' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={handleDrop}
    >
      <input
        className="visually-hidden"
        type="file"
        accept="application/pdf,.pdf"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Bez wyczyszczenia ponowny wybór tego samego pliku nie wywołałby zdarzenia.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
      <span className="upload__title">{compact ? 'Wgraj kolejny PDF' : 'Upuść PDF tutaj'}</span>
      <span className="upload__button">Wybierz plik</span>
      <span className="upload__hint">Tylko PDF, do 10 MB</span>
    </label>
  );
}
