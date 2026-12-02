import { useCallback, useRef, useState } from 'react';
import { createWorker } from 'tesseract.js';
import { parseOrderCaptureText, type CaptureParseResult } from '../orderCaptureParse';

type Props = {
  disabled?: boolean;
  onParsed: (result: CaptureParseResult) => void;
};

async function fileToImageSource(file: File) {
  return file;
}

export function OrderCaptureImport({ disabled, onParsed }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const runOcr = useCallback(async (file: File) => {
    setBusy(true);
    setError('');
    setNote('Leyendo captura…');
    setProgress(0);
    const url = URL.createObjectURL(file);
    setPreview(url);
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker('spa', 1, {
        logger: (message) => {
          if (message.status === 'recognizing text' && typeof message.progress === 'number') {
            setProgress(Math.round(message.progress * 100));
          }
        },
      });
      const source = await fileToImageSource(file);
      const { data } = await worker.recognize(source);
      const parsed = parseOrderCaptureText(data.text || '');
      if (!parsed.firstName && !parsed.guideNumber && !parsed.salePrice) {
        throw new Error('No pude leer datos claros de la captura. Prueba con una imagen más nítida.');
      }
      onParsed(parsed);
      setNote('Datos cargados. Revisa y confirma en el formulario.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo leer la captura.');
      setNote('');
    } finally {
      if (worker) await worker.terminate();
      setBusy(false);
      setProgress(0);
    }
  }, [onParsed]);

  async function onFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Solo se admiten imágenes (PNG, JPG, WEBP…).');
      return;
    }
    await runOcr(file);
  }

  return (
    <section
      className={`panel order-capture${busy ? ' is-busy' : ''}`}
      onPaste={(event) => {
        if (disabled || busy) return;
        const items = event.clipboardData?.items;
        if (!items) return;
        for (const item of items) {
          if (item.type.startsWith('image/')) {
            event.preventDefault();
            const file = item.getAsFile();
            if (file) void runOcr(file);
            break;
          }
        }
      }}
    >
      <header className="panel-head">
        <h2>Pegar captura de orden</h2>
        <span className="muted">Sin IA · OCR local</span>
      </header>
      <p className="order-capture-lede">
        Pega aquí (Ctrl+V) o sube la captura de Dropi/LucidBot. Se rellenan guía, cliente, ciudad,
        transportadora, estado, precios y referencias para que solo confirmes y elijas asesora.
      </p>

      <div
        className="order-capture-drop"
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onClick={() => !disabled && !busy && inputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (disabled || busy) return;
          void onFiles(event.dataTransfer.files);
        }}
      >
        {preview ? (
          <img src={preview} alt="Vista previa de la captura" className="order-capture-preview" />
        ) : (
          <div className="order-capture-placeholder">
            <strong>Suelta la imagen o pégala</strong>
            <span>También puedes elegir un archivo</span>
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          hidden
          disabled={disabled || busy}
          onChange={(event) => {
            void onFiles(event.target.files);
            event.currentTarget.value = '';
          }}
        />
      </div>

      {busy && (
        <div className="order-capture-progress" aria-live="polite">
          <div className="order-capture-progress-bar" style={{ width: `${Math.max(progress, 8)}%` }} />
          <span>Analizando… {progress}%</span>
        </div>
      )}
      {note && !error && <p className="order-capture-note">{note}</p>}
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}
