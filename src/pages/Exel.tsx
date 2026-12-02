import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  allocateExcelRefs,
  createExcelOrder,
  deleteExcelOrder,
  excelScan,
  getExcelData,
  updateExcelOrder,
} from '../api';

/** Temporal: Exel no anexa pares de bodega (sin existencia). Pon true junto al flag del servidor para reactivar. */
const EXCEL_ALLOCATE_FROM_WAREHOUSE = false;
import {
  DATE_RANGE_OPTIONS,
  type DateRangeKey,
  handleDateFilterEnterKey,
  listMonthOptions,
  resolveDateRange,
  resolveMonthRange,
} from '../dateFilterEnter';
import { SHOE_SIZES, channelLabel, formatMoney } from '../format';

function formatSheetDate(value: string) {
  const text = String(value || '').trim();
  if (!text) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split('-');
    return `${day}/${month}/${year}`;
  }
  return text;
}

function formatPersonName(value: string) {
  const text = String(value || '').trim().replace(/\s+/g, ' ');
  if (!text) return '—';
  return text
    .split(' ')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}
import type { ExcelModuleData, ExcelOrder, ExcelRefLine, ExcelSheet, ExcelShipStatus, Reference } from '../types';
import { useUi } from '../ui';
import { PageHeader } from '../components/PageHeader';
import { StatusPill } from '../components/StatusPill';
import { CityPicker } from '../components/CityPicker';
import { Modal } from '../components/Modal';
import { OrderCaptureImport } from '../components/OrderCaptureImport';
import { COLOMBIA_CITIES, findColombiaCity } from '../data/colombia';
import type { CaptureParseResult } from '../orderCaptureParse';
import { normalizeCaptureText } from '../orderCaptureParse';

const TRANSPORTS = ['Interrapidisimo', 'Coordinadora', 'Envia', 'TCC'] as const;
type Transport = (typeof TRANSPORTS)[number];
const DEFAULT_ADVISOR = 'Fernanda';

type RefLineForm = {
  key: string;
  referenceId: string;
  pairs: string;
  size: string;
  pairCodes: string[];
  allocateNote: string;
};

type FormState = {
  customId: string;
  guideNumber: string;
  firstName: string;
  lastName: string;
  phone: string;
  transport: string;
  advisor: string;
  shipStatus: ExcelShipStatus;
  costPrice: string;
  salePrice: string;
  shippingPrice: string;
  orderDate: string;
  city: string;
  department: string;
  cityCode: string;
  pairId: string;
  linkedCode: string;
  refLines: RefLineForm[];
};

function displaySheetId(order: ExcelOrder) {
  if (order.sheet === 'Luci Bot') return order.customId?.trim() || '—';
  return order.qrCode || order.id.slice(0, 8);
}

function todayBogota() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
}

function newRefLine(referenceId = '', pairs = '1', size = '', pairCodes: string[] = []): RefLineForm {
  return {
    key: crypto.randomUUID(),
    referenceId,
    pairs,
    size,
    pairCodes,
    allocateNote: '',
  };
}

function emptyForm(): FormState {
  return {
    customId: '',
    guideNumber: '',
    firstName: '',
    lastName: '',
    phone: '',
    transport: '',
    advisor: DEFAULT_ADVISOR,
    shipStatus: 'Enviado',
    costPrice: '',
    salePrice: '',
    shippingPrice: '',
    orderDate: todayBogota(),
    city: '',
    department: '',
    cityCode: '',
    pairId: '',
    linkedCode: '',
    refLines: [newRefLine()],
  };
}

function refsToFormLines(refs: ExcelRefLine[] | undefined): RefLineForm[] {
  if (!refs?.length) return [newRefLine()];
  return refs.map((item) => newRefLine(
    item.referenceId,
    String(item.pairs || 1),
    item.size || '',
    item.pairCodes || [],
  ));
}

function fabricationFromLines(lines: RefLineForm[], references: Reference[]) {
  return lines.reduce((sum, line) => {
    const ref = references.find((item) => item.id === line.referenceId);
    if (!ref) return sum;
    const pairs = Math.max(0, Number(String(line.pairs || '').replace(/\D/g, '')) || 0);
    return sum + ref.price * pairs;
  }, 0);
}

function moneyNumber(value: string) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

/** Miles con punto (es-CO): 200000 → 200.000 */
function formatThousands(value: string | number) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function moneyDigits(value: string) {
  return String(value || '').replace(/\D/g, '');
}

function findCityFromCapture(city: string, department: string) {
  const labeled = [city, department].filter(Boolean).join(', ');
  const direct = (labeled && findColombiaCity(labeled)) || (city && findColombiaCity(city)) || null;
  if (direct) return direct;
  const nCity = normalizeCaptureText(city);
  const nDept = normalizeCaptureText(department);
  if (!nCity) return null;
  return COLOMBIA_CITIES.find((item) => {
    const ic = normalizeCaptureText(item.city);
    const id = normalizeCaptureText(item.department);
    if (nDept) return ic === nCity && (id === nDept || id.includes(nDept) || nDept.includes(id));
    return ic === nCity;
  }) || null;
}

function matchCaptureReference(references: Reference[], code: string, color: string, nameHint = '') {
  const codeKey = normalizeCaptureText(code);
  const hintKey = normalizeCaptureText(nameHint || code);
  if (!codeKey && !hintKey) return null;
  const colorKey = normalizeCaptureText(color);
  const tokens = Array.from(new Set(
    `${hintKey} ${codeKey}`
      .split(/\s+/)
      .map((part) => part.trim())
      .filter((part) => part.length > 2 && part !== 'calzado'),
  ));

  const candidates = references.filter((item) => {
    const ic = normalizeCaptureText(item.code);
    const iname = normalizeCaptureText(item.name);
    if (codeKey && (ic === codeKey || iname === codeKey)) return true;
    if (hintKey && (ic === hintKey || iname === hintKey)) return true;
    return tokens.some((token) => (
      ic === token
      || iname === token
      || ic.includes(token)
      || iname.includes(token)
      || token.includes(ic)
    ));
  });
  if (!candidates.length) return null;
  if (!colorKey) return candidates[0];
  return candidates.find((item) => normalizeCaptureText(item.color) === colorKey)
    || candidates.find((item) => {
      const ic = normalizeCaptureText(item.color);
      return ic.includes(colorKey) || colorKey.includes(ic);
    })
    || candidates[0];
}

function normalizeTransport(value: string) {
  const text = String(value || '').trim();
  if (!text) return '';
  const hit = TRANSPORTS.find((item) => item.toLowerCase() === text.toLowerCase());
  return hit || '';
}

function orderProfit(cost: number, sale: number, shipping: number, status: ExcelShipStatus) {
  if (status === 'Devolución') return -shipping;
  return sale - cost - shipping;
}

function shipStatusClass(status: ExcelShipStatus) {
  if (status === 'Devolución') return 'ship-devolucion';
  if (status === 'Problema') return 'ship-problema';
  if (status === 'Entregado') return 'ship-entregado';
  return 'ship-enviado';
}

function orderRefLines(order: ExcelOrder) {
  if (order.refs?.length) {
    return order.refs.map((item) => ({
      key: `${item.referenceId}-${item.code}-${item.color}-${item.size}-${(item.pairCodes || []).join('-')}`,
      code: item.code,
      color: item.color,
      size: item.size || '',
      pairs: item.pairs,
      pairCodes: item.pairCodes || [],
    }));
  }
  if (order.referenceCode) {
    return [{
      key: `${order.pairId || order.id}-pair`,
      code: order.referenceCode,
      color: order.pairColor || '',
      size: order.pairSize || '',
      pairs: 1,
      pairCodes: order.qrCode ? [order.qrCode] : [],
    }];
  }
  return [];
}

function readSheet(value: string | null): ExcelSheet {
  if (value === 'Dropi' || value === 'Articos' || value === 'Evalook' || value === 'Luci Bot') return value;
  return 'Dropi';
}

export function Exel() {
  const { bump, notify, version } = useUi();
  const [params, setParams] = useSearchParams();
  const sheet = readSheet(params.get('hoja'));
  const [data, setData] = useState<ExcelModuleData | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [scanCode, setScanCode] = useState('');
  const [scanNote, setScanNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [advisorFilter, setAdvisorFilter] = useState('');
  const [transportFilter, setTransportFilter] = useState('');
  const [dateRange, setDateRange] = useState<DateRangeKey>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [appliedFrom, setAppliedFrom] = useState('');
  const [appliedTo, setAppliedTo] = useState('');
  const [monthPick, setMonthPick] = useState('');
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const dateEnterRef = useRef(0);

  useEffect(() => {
    if (params.get('hoja') === sheet) return;
    setParams({ hoja: sheet }, { replace: true });
  }, [params, sheet, setParams]);

  useEffect(() => {
    let cancel = false;
    getExcelData(sheet)
      .then((next) => { if (!cancel) setData(next); })
      .catch((caught: unknown) => {
        if (!cancel) setError(caught instanceof Error ? caught.message : 'No se pudo cargar Exel.');
      });
    return () => { cancel = true; };
  }, [sheet, version]);

  useEffect(() => { scanRef.current?.focus(); }, [sheet]);

  function selectSheet(name: ExcelSheet) {
    if (name === sheet) return;
    setParams({ hoja: name }, { replace: true });
    setEditingId(null);
    setForm(emptyForm());
    setScanNote('');
    setScanCode('');
    setError('');
  }

  const references = data?.references || [];

  const fabricationTotal = useMemo(
    () => fabricationFromLines(form.refLines, references),
    [form.refLines, references],
  );

  const costForProfit = form.refLines.some((line) => line.referenceId)
    ? fabricationTotal
    : moneyNumber(form.costPrice);

  const profitPreview = useMemo(() => (
    orderProfit(
      costForProfit,
      moneyNumber(form.salePrice),
      moneyNumber(form.shippingPrice),
      form.shipStatus,
    )
  ), [form.salePrice, costForProfit, form.shippingPrice, form.shipStatus]);

  const advisorOptions = useMemo(() => {
    const blocked = new Set(['lucid bot', 'luci bot']);
    const names = new Set<string>([DEFAULT_ADVISOR]);
    (data?.summary.orders || []).forEach((row) => {
      const name = row.advisor.trim();
      if (name && !blocked.has(name.toLowerCase())) names.add(name);
    });
    (data?.people || []).forEach((person) => {
      const name = person.advisor.trim();
      if (name && !blocked.has(name.toLowerCase())) names.add(name);
    });
    if (form.advisor.trim()) names.add(form.advisor.trim());
    return Array.from(names).sort((a, b) => {
      if (a.toLowerCase() === DEFAULT_ADVISOR.toLowerCase()) return -1;
      if (b.toLowerCase() === DEFAULT_ADVISOR.toLowerCase()) return 1;
      return a.localeCompare(b, 'es');
    });
  }, [data, form.advisor]);

  useEffect(() => {
    if (!form.refLines.some((line) => line.referenceId)) return;
    setForm((current) => {
      const nextCost = String(fabricationFromLines(current.refLines, references) || '');
      if (current.costPrice === nextCost) return current;
      return { ...current, costPrice: nextCost };
    });
  }, [form.refLines, references]);

  useEffect(() => {
    if (!EXCEL_ALLOCATE_FROM_WAREHOUSE) return;
    const readyLines = form.refLines.filter((line) => line.referenceId && line.size && Number(line.pairs || 0) > 0);
    if (!readyLines.length) return;
    let cancel = false;
    const timer = window.setTimeout(() => {
      void allocateExcelRefs({
        excludeOrderId: editingId,
        refs: readyLines.map((line) => ({
          referenceId: line.referenceId,
          size: line.size,
          pairs: Math.max(1, Number(String(line.pairs || '').replace(/\D/g, '')) || 1),
          pairCodes: line.pairCodes,
        })),
      }).then((result) => {
        if (cancel) return;
        setForm((current) => {
          let changed = false;
          const nextLines = current.refLines.map((line) => {
            if (!line.referenceId || !line.size) {
              if (!line.pairCodes.length && !line.allocateNote) return line;
              changed = true;
              return { ...line, pairCodes: [], allocateNote: '' };
            }
            const match = result.refs.find((item) => (
              item.referenceId === line.referenceId
              && item.size === line.size
              && item.pairs === Math.max(1, Number(String(line.pairs || '').replace(/\D/g, '')) || 1)
            ));
            if (!match) return line;
            const codes = match.pairCodes || [];
            const same = codes.length === line.pairCodes.length && codes.every((code, index) => code === line.pairCodes[index]);
            if (same && !line.allocateNote) return line;
            changed = true;
            return {
              ...line,
              pairCodes: codes,
              allocateNote: codes.length
                ? `Anexados a la persona: ${codes.join(', ')}`
                : '',
            };
          });
          return changed ? { ...current, refLines: nextLines } : current;
        });
      }).catch((caught: unknown) => {
        if (cancel) return;
        const message = caught instanceof Error ? caught.message : 'No se pudieron anexar códigos de bodega.';
        setForm((current) => ({
          ...current,
          refLines: current.refLines.map((line) => (
            line.referenceId && line.size
              ? { ...line, allocateNote: message, pairCodes: line.pairCodes }
              : line
          )),
        }));
      });
    }, 280);
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [
    editingId,
    form.refLines.map((line) => `${line.key}:${line.referenceId}:${line.size}:${line.pairs}`).join('|'),
  ]);

  const filteredOrders = useMemo(() => {
    const rows = data?.summary.orders || [];
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (advisorFilter && row.advisor.trim().toLowerCase() !== advisorFilter.trim().toLowerCase()) return false;
      if (transportFilter && row.transport !== transportFilter) return false;
      if (appliedFrom && row.orderDate < appliedFrom) return false;
      if (appliedTo && row.orderDate > appliedTo) return false;
      if (!q) return true;
      const refsText = orderRefLines(row)
        .map((item) => `${item.code} ${item.color} ${item.size} ${item.pairs}`)
        .join(' ');
      return `${row.guideNumber} ${row.firstName} ${row.lastName} ${row.phone || ''} ${row.customId || ''} ${row.city} ${row.department} ${row.transport} ${row.advisor} ${row.qrCode || ''} ${row.shipStatus} ${refsText}`
        .toLowerCase()
        .includes(q);
    });
  }, [data, query, advisorFilter, transportFilter, appliedFrom, appliedTo]);

  const filteredProfit = useMemo(
    () => filteredOrders.reduce((sum, row) => sum + row.profit, 0),
    [filteredOrders],
  );

  function applyDateFilter() {
    setAppliedFrom(dateFrom);
    setAppliedTo(dateTo);
    setDateRange(dateFrom || dateTo ? 'custom' : 'all');
    setMonthPick('');
  }

  function pickRange(key: DateRangeKey) {
    const range = resolveDateRange(key);
    setDateRange(key);
    setDateFrom(range.from);
    setDateTo(range.to);
    setAppliedFrom(range.from);
    setAppliedTo(range.to);
    setMonthPick('');
  }

  function pickMonth(value: string) {
    setMonthPick(value);
    if (!value) {
      setDateRange('all');
      setDateFrom('');
      setDateTo('');
      setAppliedFrom('');
      setAppliedTo('');
      return;
    }
    const range = resolveMonthRange(value);
    setDateRange('custom');
    setDateFrom(range.from);
    setDateTo(range.to);
    setAppliedFrom(range.from);
    setAppliedTo(range.to);
  }

  function clearSheetFilters() {
    setQuery('');
    setAdvisorFilter('');
    setTransportFilter('');
    setDateFrom('');
    setDateTo('');
    setAppliedFrom('');
    setAppliedTo('');
    setDateRange('all');
    setMonthPick('');
  }

  function updateRefLine(key: string, patch: Partial<RefLineForm>) {
    setForm((current) => ({
      ...current,
      refLines: current.refLines.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        if (patch.referenceId != null || patch.size != null || patch.pairs != null) {
          next.pairCodes = patch.referenceId != null || patch.size != null ? [] : line.pairCodes;
          next.allocateNote = '';
        }
        return next;
      }),
    }));
  }

  function addRefLine() {
    setForm((current) => ({
      ...current,
      refLines: [...current.refLines, newRefLine()],
    }));
  }

  function removeRefLine(key: string) {
    setForm((current) => ({
      ...current,
      refLines: current.refLines.length <= 1
        ? [newRefLine()]
        : current.refLines.filter((line) => line.key !== key),
    }));
  }

  function loadOrder(order: ExcelOrder) {
    const matched = order.city
      ? findColombiaCity(`${order.city}, ${order.department}`) || findColombiaCity(order.city)
      : null;
    setEditingId(order.id);
    setForm({
      customId: order.customId || '',
      guideNumber: order.guideNumber,
      firstName: order.firstName,
      lastName: order.lastName,
      phone: order.phone || '',
      transport: normalizeTransport(order.transport),
      advisor: order.advisor,
      shipStatus: order.shipStatus,
      costPrice: String(order.costPrice || ''),
      salePrice: String(order.salePrice || ''),
      shippingPrice: String(order.shippingPrice || ''),
      orderDate: order.orderDate,
      city: order.city || '',
      department: order.department || '',
      cityCode: matched?.code || '',
      pairId: order.pairId || '',
      linkedCode: order.qrCode || '',
      refLines: refsToFormLines(order.refs),
    });
    setScanNote(order.qrCode ? `Editando pedido vinculado a ${order.qrCode}.` : 'Editando pedido.');
  }

  function resetForm() {
    setEditingId(null);
    setForm(emptyForm());
    setScanNote('');
    setScanCode('');
    scanRef.current?.focus();
  }

  function clearBroughtData() {
    setEditingId(null);
    setForm(emptyForm());
    setScanNote('');
    setScanCode('');
    setError('');
    scanRef.current?.focus();
  }

  function applyCapture(parsed: CaptureParseResult) {
    const cityHit = findCityFromCapture(parsed.city, parsed.department);
    const refLines = parsed.products.length
      ? parsed.products.map((product) => {
        const ref = matchCaptureReference(references, product.code, product.color, product.nameHint);
        return newRefLine(ref?.id || '', String(product.pairs || 1), product.size || '');
      })
      : [newRefLine()];
    const matchedCount = refLines.filter((line) => line.referenceId).length;
    const sizedCount = refLines.filter((line) => line.size).length;
    const costFromRefs = fabricationFromLines(refLines, references);
    const transport = normalizeTransport(parsed.transport) || parsed.transport || '';
    setEditingId(null);
    setForm((current) => ({
      ...emptyForm(),
      customId: sheet === 'Luci Bot' ? (parsed.orderNumber || current.customId) : '',
      guideNumber: parsed.guideNumber || '',
      firstName: parsed.firstName || '',
      lastName: parsed.lastName || '',
      phone: parsed.phone || '',
      transport,
      advisor: current.advisor || DEFAULT_ADVISOR,
      shipStatus: parsed.shipStatus || 'Enviado',
      costPrice: String(costFromRefs || parsed.costPrice || ''),
      salePrice: String(parsed.salePrice || ''),
      shippingPrice: String(parsed.shippingPrice || ''),
      orderDate: parsed.orderDate || todayBogota(),
      city: cityHit?.city || parsed.city || '',
      department: cityHit?.department || parsed.department || '',
      cityCode: cityHit?.code || '',
      refLines,
    }));
    const missingRefs = parsed.products.length - matchedCount;
    setScanNote(
      [
        'Captura leída.',
        parsed.guideNumber ? `Guía ${parsed.guideNumber}.` : '',
        parsed.shipStatus ? `Estado ${parsed.shipStatus}.` : '',
        transport ? `Transportadora ${transport}.` : '',
        parsed.orderDate ? `Fecha ${parsed.orderDate}.` : '',
        sizedCount ? `${sizedCount} talla(s).` : '',
        matchedCount ? `${matchedCount} referencia(s) enlazada(s).` : '',
        missingRefs > 0 ? `${missingRefs} sin match en catálogo: elige la referencia a mano.` : '',
        'Confirma los datos y la asesora antes de guardar.',
      ].filter(Boolean).join(' '),
    );
    setError('');
    notify('Captura cargada en el formulario. Revisa y guarda.', 'ok');
  }

  async function handleScan(raw?: string) {
    const code = String(raw ?? scanCode).trim();
    if (!code) return;
    setBusy(true);
    setError('');
    try {
      const result = await excelScan(code, sheet);
      setForm((current) => {
        const refId = result.pair.referenceId;
        const size = result.pair.size || '';
        let refLines = current.refLines;
        if (refId) {
          const existing = refLines.find((line) => line.referenceId === refId && line.size === size);
          if (existing) {
            const pairs = Math.max(1, (Number(existing.pairs) || 0) + 1);
            const codes = existing.pairCodes.includes(result.pair.qrCode)
              ? existing.pairCodes
              : [...existing.pairCodes, result.pair.qrCode];
            refLines = refLines.map((line) => (
              line.key === existing.key
                ? { ...line, pairs: String(pairs), size: size || line.size, pairCodes: codes, allocateNote: '' }
                : line
            ));
          } else if (!refLines[0]?.referenceId && refLines.length === 1) {
            refLines = [newRefLine(refId, '1', size, result.pair.qrCode ? [result.pair.qrCode] : [])];
          } else {
            refLines = [
              ...refLines.filter((line) => line.referenceId),
              newRefLine(refId, '1', size, result.pair.qrCode ? [result.pair.qrCode] : []),
            ];
          }
        }
        return {
          ...current,
          guideNumber: result.suggested.guideNumber || current.guideNumber,
          firstName: result.suggested.firstName || current.firstName,
          lastName: result.suggested.lastName || current.lastName,
          phone: result.suggested.phone || result.person?.phone || current.phone,
          transport: normalizeTransport(result.suggested.transport) || current.transport,
          advisor: result.suggested.advisor || current.advisor || DEFAULT_ADVISOR,
          shipStatus: result.suggested.shipStatus,
          costPrice: String(fabricationFromLines(refLines, references) || result.suggested.costPrice || current.costPrice || ''),
          salePrice: String(result.suggested.salePrice || ''),
          shippingPrice: String(result.suggested.shippingPrice || current.shippingPrice || ''),
          orderDate: result.suggested.orderDate,
          pairId: result.suggested.pairId,
          linkedCode: result.pair.qrCode,
          refLines,
        };
      });
      setScanNote(result.suggested.message);
      notify(result.suggested.message, 'ok');
      if (!result.suggested.channelMatch && result.pair.channel) {
        notify(`El par salió por ${channelLabel[result.pair.channel]}, y esta hoja suele mapear a ${channelLabel[result.suggested.channelHint]}.`, 'info');
      }
      setScanCode('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo leer el código.');
    } finally {
      setBusy(false);
      scanRef.current?.focus();
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!form.transport) {
      setError('Elige una transportadora: Interrapidisimo, Coordinadora, Envia o TCC.');
      return;
    }
    const refsPayload = form.refLines
      .filter((line) => line.referenceId)
      .map((line) => ({
        referenceId: line.referenceId,
        pairs: Math.max(1, Number(String(line.pairs || '').replace(/\D/g, '')) || 1),
        size: line.size,
        pairCodes: line.pairCodes,
      }));
    if (refsPayload.some((line) => !line.size)) {
      setError('Elige la talla de cada referencia.');
      return;
    }
    if (EXCEL_ALLOCATE_FROM_WAREHOUSE && refsPayload.some((line) => !line.pairCodes.length)) {
      setError('Cada referencia debe tener códigos de bodega anexados a la persona.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        sheet,
        customId: sheet === 'Luci Bot' ? form.customId : '',
        guideNumber: form.guideNumber,
        firstName: form.firstName,
        lastName: form.lastName,
        phone: form.phone,
        transport: form.transport,
        advisor: form.advisor,
        shipStatus: form.shipStatus,
        costPrice: refsPayload.length ? fabricationTotal : moneyNumber(form.costPrice),
        salePrice: moneyNumber(form.salePrice),
        shippingPrice: moneyNumber(form.shippingPrice),
        orderDate: form.orderDate,
        city: form.city,
        department: form.department,
        refs: refsPayload,
        pairId: form.pairId || null,
      };
      const next = editingId
        ? await updateExcelOrder(editingId, payload)
        : await createExcelOrder(payload);
      setData(next);
      bump();
      notify(editingId ? 'Pedido actualizado en Exel.' : 'Pedido digitalizado en Exel.', 'ok');
      resetForm();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo guardar el pedido.');
    } finally {
      setBusy(false);
    }
  }

  async function removeOrder(order: ExcelOrder) {
    if (!window.confirm(`¿Eliminar el pedido de ${order.firstName} ${order.lastName}?`)) return;
    setBusy(true);
    setError('');
    try {
      const next = await deleteExcelOrder(order.id);
      setData(next);
      if (editingId === order.id) resetForm();
      bump();
      notify('Pedido eliminado de Exel.', 'ok');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo eliminar.');
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(order: ExcelOrder, shipStatus: ExcelShipStatus) {
    if (order.shipStatus === shipStatus) return;
    setStatusBusyId(order.id);
    setError('');
    try {
      const next = await updateExcelOrder(order.id, { shipStatus });
      setData(next);
      if (editingId === order.id) {
        setForm((current) => ({ ...current, shipStatus }));
      }
      bump();
      notify(
        shipStatus === 'Devolución'
          ? `Devolución marcada: se resta el envío (${formatMoney(order.shippingPrice)}) del total.`
          : `Estado actualizado a ${shipStatus}.`,
        'ok',
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo actualizar el estado.');
    } finally {
      setStatusBusyId(null);
    }
  }

  const channel = data?.sheetChannel[sheet];
  const shipStatuses = data?.shipStatuses || ['Enviado', 'Problema', 'Devolución', 'Entregado'];
  const monthOptions = useMemo(() => listMonthOptions(24), []);

  return (
    <div className="stack page exel-page">
      <PageHeader
        eyebrow="Cuentas"
        title="Exel"
        text="Llena arriba como una fila nueva y ve la hoja completa abajo. Escanea el par, arma las referencias con pares para el costo de fabricación y elige la ciudad de Colombia sin mover inventario."
      />

      <div className="exel-toolbar">
        <div className="filter-ranges exel-sheets" role="tablist" aria-label="Hojas del Excel">
          {(data?.sheets || ['Dropi', 'Articos', 'Evalook', 'Luci Bot']).map((name) => (
            <button
              key={name}
              type="button"
              className={`channel-${data?.sheetChannel[name] || ''} ${sheet === name ? 'active' : ''}`}
              onClick={() => selectSheet(name)}
            >
              {name}
            </button>
          ))}
        </div>
        {data && (
          <div className="exel-toolbar-meta">
            <span>{filteredOrders.length} de {data.summary.count} filas</span>
            <strong>{formatMoney(filteredProfit)}</strong>
            {channel && <small>Canal {channelLabel[channel]}</small>}
          </div>
        )}
      </div>

      {error && <p className="form-error">{error}</p>}

      {!editingId && (
        <OrderCaptureImport
          disabled={busy}
          onParsed={(parsed) => applyCapture(parsed)}
        />
      )}

      <section className="panel exel-entry">
        {editingId ? (
          <>
            <header className="panel-head">
              <h2>Nueva fila</h2>
            </header>
            <p className="muted exel-edit-hint">
              Estás editando un pedido en la ventana emergente. Guarda o cancela ahí para volver a agregar filas nuevas.
            </p>
          </>
        ) : (
          <>
            <header className="panel-head">
              <h2>Nueva fila</h2>
              <div className="exel-entry-tags">
                {form.linkedCode && <StatusPill status="salida" channel={channel} />}
                {form.linkedCode && <span className="pill inventario">Par {form.linkedCode}</span>}
              </div>
            </header>

        <form
          className="exel-scan-row exel-scan-row-slim"
          onSubmit={(event) => { event.preventDefault(); void handleScan(); }}
        >
          <label className="field">
            <span>Escanear par</span>
            <input
              ref={scanRef}
              value={scanCode}
              onChange={(event) => setScanCode(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                void handleScan(scanCode);
              }}
              placeholder="Pistola o código del par"
              autoComplete="off"
              disabled={busy}
            />
          </label>
          <button className="btn primary" type="submit" disabled={busy}>Traer datos</button>
          <button
            className="btn ghost"
            type="button"
            disabled={busy}
            onClick={clearBroughtData}
            title="Limpia guía, referencias, precios y datos traídos"
          >
            Limpiar datos
          </button>
        </form>
        {scanNote && <p className="scan-result ok compact-note"><span>{scanNote}</span></p>}

        <div className="exel-refs-block">
          <div className="exel-refs-head">
            <div>
              <h3>Referencias del pedido</h3>
              <p>
                Elige referencia, talla y pares. El sistema anexa automáticamente los códigos de bodega
                a esta persona y quedan ligados a ella.
              </p>
            </div>
            <button className="btn ghost" type="button" onClick={addRefLine} disabled={busy || !references.length}>
              Agregar referencia
            </button>
          </div>
          {!references.length && (
            <p className="muted exel-refs-empty">Aún no hay referencias creadas en el catálogo.</p>
          )}
          <div className="exel-refs-list">
            {form.refLines.map((line, index) => {
              const ref = references.find((item) => item.id === line.referenceId);
              const pairs = Math.max(0, Number(String(line.pairs || '').replace(/\D/g, '')) || 0);
              const lineTotal = ref ? ref.price * pairs : 0;
              return (
                <div className="exel-ref-card" key={line.key}>
                  <div className="exel-ref-row">
                    <label className="field exel-ref-pick">
                      <span>Referencia {index + 1}</span>
                      <select
                        value={line.referenceId}
                        disabled={busy || !references.length}
                        onChange={(event) => updateRefLine(line.key, { referenceId: event.target.value })}
                      >
                        <option value="">Elegir referencia guardada…</option>
                        {references.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.code} · {item.color} · {formatMoney(item.price)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field exel-ref-pairs">
                      <span>Pares</span>
                      <input
                        inputMode="numeric"
                        value={line.pairs}
                        disabled={busy}
                        onChange={(event) => updateRefLine(line.key, { pairs: event.target.value.replace(/\D/g, '') })}
                        placeholder="1"
                      />
                    </label>
                    <label className="field exel-ref-size">
                      <span>Talla</span>
                      <select
                        value={line.size}
                        disabled={busy}
                        onChange={(event) => updateRefLine(line.key, { size: event.target.value })}
                        required={!!line.referenceId}
                      >
                        <option value="">Elegir…</option>
                        {SHOE_SIZES.map((size) => (
                          <option key={size} value={size}>{size}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field exel-ref-unit">
                      <span>Precio ref.</span>
                      <input value={ref ? formatMoney(ref.price) : '—'} readOnly />
                    </label>
                    <label className="field exel-ref-total">
                      <span>Subtotal</span>
                      <input value={ref ? formatMoney(lineTotal) : '—'} readOnly />
                    </label>
                    <button
                      className="btn ghost exel-ref-remove"
                      type="button"
                      disabled={busy || form.refLines.length <= 1}
                      onClick={() => removeRefLine(line.key)}
                      title="Quitar referencia"
                    >
                      Quitar
                    </button>
                  </div>
                  {EXCEL_ALLOCATE_FROM_WAREHOUSE ? (
                    <div className="exel-ref-codes">
                      <span className="exel-ref-codes-label">Códigos anexados</span>
                      {line.pairCodes.length ? (
                        <div className="exel-ref-code-list">
                          {line.pairCodes.map((code) => (
                            <span className="exel-ref-code-pill" key={code}>{code}</span>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">
                          {line.referenceId && line.size
                            ? (line.allocateNote || 'Buscando pares en bodega…')
                            : 'Elige referencia y talla para anexar el código de bodega'}
                        </span>
                      )}
                      {!!line.allocateNote && !!line.pairCodes.length && (
                        <small className="exel-ref-codes-note">{line.allocateNote}</small>
                      )}
                      {!!line.allocateNote && !line.pairCodes.length && (
                        <small className="exel-ref-codes-warn">{line.allocateNote}</small>
                      )}
                    </div>
                  ) : (
                    <div className="exel-ref-codes">
                      <span className="muted">Sin anexar códigos de bodega (desactivado por ahora).</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="exel-refs-sum">
            <span>Fabricación total</span>
            <strong>{formatMoney(fabricationTotal)}</strong>
          </div>
        </div>

        <form className="exel-entry-grid" onSubmit={submit}>
          {sheet === 'Luci Bot' && (
            <label className="field">
              <span>ID</span>
              <input
                value={form.customId}
                onChange={(event) => setForm({ ...form, customId: event.target.value.slice(0, 60) })}
                placeholder="Escribe el ID"
              />
            </label>
          )}
          <label className="field">
            <span>Número de guía</span>
            <input value={form.guideNumber} onChange={(event) => setForm({ ...form, guideNumber: event.target.value })} placeholder="Guía o tracking" />
          </label>
          <label className="field">
            <span>Nombres</span>
            <input value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} required />
          </label>
          <label className="field">
            <span>Apellidos</span>
            <input value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} required />
          </label>
          <label className="field">
            <span>Celular</span>
            <input
              inputMode="tel"
              value={form.phone}
              onChange={(event) => setForm({ ...form, phone: event.target.value.replace(/[^\d+\s()-]/g, '').slice(0, 20) })}
              placeholder="300 000 0000"
            />
          </label>
          <CityPicker
            city={form.city}
            department={form.department}
            cityCode={form.cityCode}
            disabled={busy}
            onPick={(next) => setForm((current) => ({
              ...current,
              city: next.city,
              department: next.department,
              cityCode: next.code,
            }))}
          />
          <label className="field">
            <span>Departamento</span>
            <input value={form.department} readOnly placeholder="Se completa al elegir ciudad" />
          </label>
          <label className="field">
            <span>Transportadora</span>
            <select
              value={form.transport}
              onChange={(event) => setForm({ ...form, transport: event.target.value as Transport | '' })}
              required
            >
              <option value="">Seleccionar…</option>
              {TRANSPORTS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Asesora</span>
            <select
              value={form.advisor || DEFAULT_ADVISOR}
              onChange={(event) => setForm({ ...form, advisor: event.target.value })}
            >
              {advisorOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Estado de envío</span>
            <select value={form.shipStatus} onChange={(event) => setForm({ ...form, shipStatus: event.target.value as ExcelShipStatus })}>
              {shipStatuses.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Precio fabricación</span>
            <input
              inputMode="numeric"
              value={form.refLines.some((line) => line.referenceId)
                ? formatThousands(fabricationTotal || '')
                : formatThousands(form.costPrice)}
              onChange={(event) => setForm({ ...form, costPrice: moneyDigits(event.target.value) })}
              placeholder="0"
              readOnly={form.refLines.some((line) => line.referenceId)}
              title={form.refLines.some((line) => line.referenceId) ? 'Se calcula con las referencias y pares' : undefined}
            />
          </label>
          <label className="field">
            <span>Precio venta</span>
            <input
              inputMode="numeric"
              value={formatThousands(form.salePrice)}
              onChange={(event) => setForm({ ...form, salePrice: moneyDigits(event.target.value) })}
              placeholder="0"
              required
            />
          </label>
          <label className="field">
            <span>Precio de envío</span>
            <input
              inputMode="numeric"
              value={formatThousands(form.shippingPrice)}
              onChange={(event) => setForm({ ...form, shippingPrice: moneyDigits(event.target.value) })}
              placeholder="0"
            />
          </label>
          <label className="field">
            <span>Fecha</span>
            <input type="date" value={form.orderDate} onChange={(event) => setForm({ ...form, orderDate: event.target.value })} required />
          </label>
          <label className="field">
            <span>Ganancia</span>
            <input value={formatMoney(profitPreview)} readOnly />
          </label>
          <div className="exel-entry-actions">
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Agregar a la hoja'}
            </button>
            {editingId && (
              <button className="btn ghost" type="button" onClick={resetForm} disabled={busy}>
                Cancelar
              </button>
            )}
          </div>
        </form>
          </>
        )}
      </section>

      {editingId && (
        <Modal
          title="Editar fila"
          text={`Corrige los datos de ${form.firstName} ${form.lastName}.`}
          wide
          className="exel-edit-modal"
          onClose={resetForm}
        >
          <div className="exel-edit-modal-body">
            {error && <p className="form-error">{error}</p>}
            <div className="exel-entry-tags">
              {form.linkedCode && <StatusPill status="salida" channel={channel} />}
              {form.linkedCode && <span className="pill inventario">Par {form.linkedCode}</span>}
            </div>

        <form
          className="exel-scan-row exel-scan-row-slim"
          onSubmit={(event) => { event.preventDefault(); void handleScan(); }}
        >
          <label className="field">
            <span>Escanear par</span>
            <input
              ref={scanRef}
              value={scanCode}
              onChange={(event) => setScanCode(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                void handleScan(scanCode);
              }}
              placeholder="Pistola o código del par"
              autoComplete="off"
              disabled={busy}
            />
          </label>
          <button className="btn primary" type="submit" disabled={busy}>Traer datos</button>
          <button
            className="btn ghost"
            type="button"
            disabled={busy}
            onClick={clearBroughtData}
            title="Limpia guía, referencias, precios y datos traídos"
          >
            Limpiar datos
          </button>
        </form>
        {scanNote && <p className="scan-result ok compact-note"><span>{scanNote}</span></p>}

        <div className="exel-refs-block">
          <div className="exel-refs-head">
            <div>
              <h3>Referencias del pedido</h3>
              <p>
                Elige referencia, talla y pares. El sistema anexa automáticamente los códigos de bodega
                a esta persona y quedan ligados a ella.
              </p>
            </div>
            <button className="btn ghost" type="button" onClick={addRefLine} disabled={busy || !references.length}>
              Agregar referencia
            </button>
          </div>
          {!references.length && (
            <p className="muted exel-refs-empty">Aún no hay referencias creadas en el catálogo.</p>
          )}
          <div className="exel-refs-list">
            {form.refLines.map((line, index) => {
              const ref = references.find((item) => item.id === line.referenceId);
              const pairs = Math.max(0, Number(String(line.pairs || '').replace(/\D/g, '')) || 0);
              const lineTotal = ref ? ref.price * pairs : 0;
              return (
                <div className="exel-ref-card" key={line.key}>
                  <div className="exel-ref-row">
                    <label className="field exel-ref-pick">
                      <span>Referencia {index + 1}</span>
                      <select
                        value={line.referenceId}
                        disabled={busy || !references.length}
                        onChange={(event) => updateRefLine(line.key, { referenceId: event.target.value })}
                      >
                        <option value="">Elegir referencia guardada…</option>
                        {references.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.code} · {item.color} · {formatMoney(item.price)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field exel-ref-pairs">
                      <span>Pares</span>
                      <input
                        inputMode="numeric"
                        value={line.pairs}
                        disabled={busy}
                        onChange={(event) => updateRefLine(line.key, { pairs: event.target.value.replace(/\D/g, '') })}
                        placeholder="1"
                      />
                    </label>
                    <label className="field exel-ref-size">
                      <span>Talla</span>
                      <select
                        value={line.size}
                        disabled={busy}
                        onChange={(event) => updateRefLine(line.key, { size: event.target.value })}
                        required={!!line.referenceId}
                      >
                        <option value="">Elegir…</option>
                        {SHOE_SIZES.map((size) => (
                          <option key={size} value={size}>{size}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field exel-ref-unit">
                      <span>Precio ref.</span>
                      <input value={ref ? formatMoney(ref.price) : '—'} readOnly />
                    </label>
                    <label className="field exel-ref-total">
                      <span>Subtotal</span>
                      <input value={ref ? formatMoney(lineTotal) : '—'} readOnly />
                    </label>
                    <button
                      className="btn ghost exel-ref-remove"
                      type="button"
                      disabled={busy || form.refLines.length <= 1}
                      onClick={() => removeRefLine(line.key)}
                      title="Quitar referencia"
                    >
                      Quitar
                    </button>
                  </div>
                  {EXCEL_ALLOCATE_FROM_WAREHOUSE ? (
                    <div className="exel-ref-codes">
                      <span className="exel-ref-codes-label">Códigos anexados</span>
                      {line.pairCodes.length ? (
                        <div className="exel-ref-code-list">
                          {line.pairCodes.map((code) => (
                            <span className="exel-ref-code-pill" key={code}>{code}</span>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">
                          {line.referenceId && line.size
                            ? (line.allocateNote || 'Buscando pares en bodega…')
                            : 'Elige referencia y talla para anexar el código de bodega'}
                        </span>
                      )}
                      {!!line.allocateNote && !!line.pairCodes.length && (
                        <small className="exel-ref-codes-note">{line.allocateNote}</small>
                      )}
                      {!!line.allocateNote && !line.pairCodes.length && (
                        <small className="exel-ref-codes-warn">{line.allocateNote}</small>
                      )}
                    </div>
                  ) : (
                    <div className="exel-ref-codes">
                      <span className="muted">Sin anexar códigos de bodega (desactivado por ahora).</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="exel-refs-sum">
            <span>Fabricación total</span>
            <strong>{formatMoney(fabricationTotal)}</strong>
          </div>
        </div>

        <form className="exel-entry-grid" onSubmit={submit}>
          {sheet === 'Luci Bot' && (
            <label className="field">
              <span>ID</span>
              <input
                value={form.customId}
                onChange={(event) => setForm({ ...form, customId: event.target.value.slice(0, 60) })}
                placeholder="Escribe el ID"
              />
            </label>
          )}
          <label className="field">
            <span>Número de guía</span>
            <input value={form.guideNumber} onChange={(event) => setForm({ ...form, guideNumber: event.target.value })} placeholder="Guía o tracking" />
          </label>
          <label className="field">
            <span>Nombres</span>
            <input value={form.firstName} onChange={(event) => setForm({ ...form, firstName: event.target.value })} required />
          </label>
          <label className="field">
            <span>Apellidos</span>
            <input value={form.lastName} onChange={(event) => setForm({ ...form, lastName: event.target.value })} required />
          </label>
          <label className="field">
            <span>Celular</span>
            <input
              inputMode="tel"
              value={form.phone}
              onChange={(event) => setForm({ ...form, phone: event.target.value.replace(/[^\d+\s()-]/g, '').slice(0, 20) })}
              placeholder="300 000 0000"
            />
          </label>
          <CityPicker
            city={form.city}
            department={form.department}
            cityCode={form.cityCode}
            disabled={busy}
            onPick={(next) => setForm((current) => ({
              ...current,
              city: next.city,
              department: next.department,
              cityCode: next.code,
            }))}
          />
          <label className="field">
            <span>Departamento</span>
            <input value={form.department} readOnly placeholder="Se completa al elegir ciudad" />
          </label>
          <label className="field">
            <span>Transportadora</span>
            <select
              value={form.transport}
              onChange={(event) => setForm({ ...form, transport: event.target.value as Transport | '' })}
              required
            >
              <option value="">Seleccionar…</option>
              {TRANSPORTS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Asesora</span>
            <select
              value={form.advisor || DEFAULT_ADVISOR}
              onChange={(event) => setForm({ ...form, advisor: event.target.value })}
            >
              {advisorOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Estado de envío</span>
            <select value={form.shipStatus} onChange={(event) => setForm({ ...form, shipStatus: event.target.value as ExcelShipStatus })}>
              {shipStatuses.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Precio fabricación</span>
            <input
              inputMode="numeric"
              value={form.refLines.some((line) => line.referenceId)
                ? formatThousands(fabricationTotal || '')
                : formatThousands(form.costPrice)}
              onChange={(event) => setForm({ ...form, costPrice: moneyDigits(event.target.value) })}
              placeholder="0"
              readOnly={form.refLines.some((line) => line.referenceId)}
              title={form.refLines.some((line) => line.referenceId) ? 'Se calcula con las referencias y pares' : undefined}
            />
          </label>
          <label className="field">
            <span>Precio venta</span>
            <input
              inputMode="numeric"
              value={formatThousands(form.salePrice)}
              onChange={(event) => setForm({ ...form, salePrice: moneyDigits(event.target.value) })}
              placeholder="0"
              required
            />
          </label>
          <label className="field">
            <span>Precio de envío</span>
            <input
              inputMode="numeric"
              value={formatThousands(form.shippingPrice)}
              onChange={(event) => setForm({ ...form, shippingPrice: moneyDigits(event.target.value) })}
              placeholder="0"
            />
          </label>
          <label className="field">
            <span>Fecha</span>
            <input type="date" value={form.orderDate} onChange={(event) => setForm({ ...form, orderDate: event.target.value })} required />
          </label>
          <label className="field">
            <span>Ganancia</span>
            <input value={formatMoney(profitPreview)} readOnly />
          </label>
          <div className="exel-entry-actions">
            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Agregar a la hoja'}
            </button>
            {editingId && (
              <button className="btn ghost" type="button" onClick={resetForm} disabled={busy}>
                Cancelar
              </button>
            )}
          </div>
        </form>
          </div>
        </Modal>
      )}

      <section className="panel exel-filters" aria-label="Filtros de la hoja">
        <header className="panel-head">
          <h2>Filtros de la hoja</h2>
          <span className="muted">{filteredOrders.length} visibles</span>
        </header>
        <div className="exel-filter-rows">
          <div className="exel-filter-row">
            <input
              className="search exel-filter-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar guía, nombre, código…"
              aria-label="Buscar en la hoja"
            />
            <div className="filter-ranges" role="tablist" aria-label="Periodo">
              {DATE_RANGE_OPTIONS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={dateRange === item.key ? 'active' : ''}
                  onClick={() => pickRange(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="exel-filter-row">
            <div className="filter-dates">
              <input
                type="date"
                className="date-input"
                value={dateFrom}
                onChange={(event) => {
                  setDateFrom(event.target.value);
                  setDateRange('custom');
                  setMonthPick('');
                }}
                onKeyDown={(event) => handleDateFilterEnterKey(event, applyDateFilter, dateEnterRef)}
                aria-label="Desde"
                title="Desde — Enter siguiente · doble Enter filtrar"
              />
              <input
                type="date"
                className="date-input"
                value={dateTo}
                onChange={(event) => {
                  setDateTo(event.target.value);
                  setDateRange('custom');
                  setMonthPick('');
                }}
                onKeyDown={(event) => handleDateFilterEnterKey(event, applyDateFilter, dateEnterRef)}
                aria-label="Hasta"
                title="Hasta — Enter siguiente · doble Enter filtrar"
              />
              <button
                type="button"
                className="btn ghost filter-go"
                disabled={!dateFrom && !dateTo}
                onClick={applyDateFilter}
              >
                Filtrar
              </button>
            </div>
            <select
              className="exel-month-select"
              value={monthPick}
              onChange={(event) => pickMonth(event.target.value)}
              aria-label="Elegir mes"
              title="Elegir mes completo"
            >
              <option value="">Elegir mes</option>
              {monthOptions.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
            <select
              value={advisorFilter}
              aria-label="Asesora"
              onChange={(event) => setAdvisorFilter(event.target.value)}
            >
              <option value="">Todas las asesoras</option>
              {advisorOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
            <select
              value={transportFilter}
              aria-label="Transportadora"
              onChange={(event) => setTransportFilter(event.target.value)}
            >
              <option value="">Todas las transportadoras</option>
              {TRANSPORTS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
            <button type="button" className="btn ghost" onClick={clearSheetFilters}>Limpiar</button>
          </div>
        </div>
      </section>

      <section className="panel exel-sheet">
        <header className="panel-head">
          <h2>Hoja {sheet}</h2>
          <span className="muted">{filteredOrders.length} visibles</span>
        </header>

        <div className="exel-sheet-wrap">
          <table className="data exel-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Número de guía</th>
                <th>Nombres</th>
                <th>Apellidos</th>
                <th>Celular</th>
                <th>Referencias</th>
                <th>Ciudad</th>
                <th>Departamento</th>
                <th>Transportadora</th>
                <th>Asesora</th>
                <th>Estado de envío</th>
                <th>Precio fabricación</th>
                <th>Precio venta</th>
                <th>Precio de envío</th>
                <th>Fecha</th>
                <th>Ganancia por pedido</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {!filteredOrders.length && (
                <tr>
                  <td colSpan={17}>No hay filas con estos filtros en {sheet}.</td>
                </tr>
              )}
              {filteredOrders.map((order, index) => {
                const refs = orderRefLines(order);
                const totalPairs = refs.reduce((sum, item) => sum + Number(item.pairs || 0), 0);
                return (
                <tr
                  key={order.id}
                  className={[
                    index % 2 ? 'exel-alt' : '',
                    order.shipStatus === 'Devolución' ? 'exel-return' : '',
                  ].filter(Boolean).join(' ') || undefined}
                >
                  <td>{displaySheetId(order)}</td>
                  <td>{order.guideNumber || '—'}</td>
                  <td>{order.firstName}</td>
                  <td>{order.lastName}</td>
                  <td className="exel-col-phone">{order.phone || '—'}</td>
                  <td className="exel-col-refs">
                    {!refs.length ? (
                      <span className="exel-refs-none">—</span>
                    ) : (
                      <div className="exel-refs-cell">
                        {refs.map((item) => (
                          <div className="exel-ref-chip" key={item.key} title={`${item.code}${item.color ? ` · ${item.color}` : ''}${item.size ? ` · talla ${item.size}` : ''} · ${item.pairs} par${item.pairs === 1 ? '' : 'es'}${(item.pairCodes || []).length ? ` · ${(item.pairCodes || []).join(', ')}` : ''}`}>
                            <span className="exel-ref-chip-code">{item.code}</span>
                            {!!item.color && <span className="exel-ref-chip-color">{item.color}</span>}
                            {!!item.size && <span className="exel-ref-chip-size">T{item.size}</span>}
                            <span className="exel-ref-chip-pairs">{item.pairs}p</span>
                            {(item.pairCodes || []).map((code) => (
                              <span className="exel-ref-chip-qr" key={code}>{code}</span>
                            ))}
                          </div>
                        ))}
                        {totalPairs > 0 && (
                          <span className="exel-refs-total">{totalPairs} par{totalPairs === 1 ? '' : 'es'}</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td>{order.city || '—'}</td>
                  <td>{order.department || '—'}</td>
                  <td>{order.transport || '—'}</td>
                  <td className="exel-col-advisor">{formatPersonName(order.advisor)}</td>
                  <td>
                    <select
                      className={`exel-status-select ${shipStatusClass(order.shipStatus)}`}
                      value={order.shipStatus}
                      disabled={statusBusyId === order.id || busy}
                      aria-label={`Estado de ${order.firstName} ${order.lastName}`}
                      onChange={(event) => void changeStatus(order, event.target.value as ExcelShipStatus)}
                    >
                      {shipStatuses.map((status) => (
                        <option key={status} value={status}>{status}</option>
                      ))}
                    </select>
                  </td>
                  <td className="money">{formatMoney(order.costPrice)}</td>
                  <td className="money">{formatMoney(order.salePrice)}</td>
                  <td className="money">{formatMoney(order.shippingPrice)}</td>
                  <td className="exel-col-date">{formatSheetDate(order.orderDate)}</td>
                  <td className={`money ${order.profit < 0 ? 'exel-loss' : ''}`}>{formatMoney(order.profit)}</td>
                  <td>
                    <div className="row-actions">
                      <button type="button" className="btn ghost" onClick={() => loadOrder(order)}>Editar</button>
                      <button type="button" className="btn danger" onClick={() => void removeOrder(order)} disabled={busy}>Borrar</button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
            {!!filteredOrders.length && (
              <tfoot>
                <tr>
                  <td colSpan={15}>Total de ganancias (filtro actual)</td>
                  <td className={`money ${filteredProfit < 0 ? 'exel-loss' : ''}`}>
                    <strong>{formatMoney(filteredProfit)}</strong>
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}
