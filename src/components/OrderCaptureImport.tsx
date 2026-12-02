import { useCallback, useRef, useState } from 'react';
import { createWorker } from 'tesseract.js';
import { parseOrderCaptureText, type CaptureParseResult } from '../orderCaptureParse';

type Props = {
  disabled?: boolean;
  onParsed: (result: CaptureParseResult) => void;
};

/** Escala + contraste para que Tesseract lea mejor tallas/colores/modelos. */
async function preprocessImageForOcr(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width < 1100 ? 2.6 : bitmap.width < 1600 ? 2 : 1.5;
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return file;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Azules de links (FLEX-AIR / CALZADO VIVES) también deben quedar oscuros
    let y = 0.299 * r + 0.587 * g + 0.114 * b;
    const isBlueText = b > r + 20 && b > g + 8 && b > 80;
    if (isBlueText) y *= 0.42;
    y = (y - 128) * 1.35 + 128;
    const v = y < 168 ? 0 : 255;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), 'image/png', 1);
  });
  return blob || file;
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
      await worker.setParameters({
        preserve_interword_spaces: '1',
        tessedit_pageseg_mode: '6',
      });
      const source = await preprocessImageForOcr(file);
      const { data } = await worker.recognize(source);
      const parsed = parseOrderCaptureText(data.text || '');
      if (!parsed.firstName && !parsed.guideNumber && !parsed.salePrice && !parsed.products.length) {
        throw new Error('No pude leer datos claros de la captura. Prueba con una imagen más nítida.');
      }
      onParsed(parsed);
      const refsNote = parsed.products.length
        ? `${parsed.products.length} referencia(s) detectada(s).`
        : 'Sin referencias claras; agrégalas a mano.';
      setNote(`Datos cargados. ${refsNote} Revisa y confirma en el formulario.`);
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
        transportadora, estado, precios y una línea de referencia por cada par (con talla).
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
