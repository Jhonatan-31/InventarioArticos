import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const file = path.join(os.tmpdir(), `evalook-${Date.now()}.sqlite`);
process.env.EVALOOK_DB = file;

const { api } = await import('./service.js');
const { closeDb } = await import('./db.js');
const { buildWorkbook } = await import('./excel.js');

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL', message);
    process.exitCode = 1;
    throw new Error(message);
  }
  console.log('OK', message);
}

try {
  const oxford = api.createReference({
    code: 'ox-40',
    name: 'Oxford clásico',
    color: 'Miel',
    line: 'Caballero',
    price: 80000,
    silhouette: 'Oxford',
    material: 'Cuero',
    location: 'A-06',
    notes: 'Punta fina',
  });
  const first = api.addStock(oxford.id, { 40: 2, 41: 1 }, 'Factura 10');
  assert(first.from === '00001' && first.to === '00003' && first.quantity === 3, 'el ingreso por talla usa 00001 a 00003');
  assert(first.pairs[0].payload === '00001' && first.pairs[0].size === '40', 'el código de barras es el número y conserva la talla');

  const oxfordNegro = api.createReference({
    code: 'ox-40',
    name: 'Oxford clásico',
    color: 'Negro',
    line: 'Caballero',
    price: 82000,
  });
  assert(oxfordNegro.code === 'OX-40' && oxfordNegro.color === 'Negro', 'la misma referencia puede existir con otro color');
  let sameColorBlocked = false;
  try {
    api.createReference({
      code: 'ox-40',
      name: 'Oxford clásico',
      color: 'Miel',
      line: 'Caballero',
      price: 80000,
    });
  } catch {
    sameColorBlocked = true;
  }
  assert(sameColorBlocked, 'no se puede repetir la misma referencia con el mismo color');

  const mocasin = api.createReference({
    code: 'MO-37',
    name: 'Mocasín',
    color: 'Negro',
    line: 'Dama',
    price: 70000,
  });
  const second = api.addStock(mocasin.id, { 37: 1 }, '');
  assert(second.from === '00004' && second.to === '00004', 'el consecutivo sigue en 00004 en otra referencia');
  assert(second.pairs[0].payload === '00004', 'el código nuevo es el número, sin texto extra');

  let blocked = false;
  try { api.scan('00001', 'salida'); } catch { blocked = true; }
  assert(blocked, 'una salida exige el canal páginas, Dropi o fábrica');

  const pages = api.scan('EVALOOK|00001|OX-40', 'salida', 'paginas');
  assert(pages.pair.status === 'salida' && pages.pair.channel === 'paginas', 'la salida a páginas marca el canal');
  assert(pages.stockLeft === 1, 'la salida descuenta el par de la bodega y deja 1 en la talla 40');
  const dropi = api.scan('00002', 'salida', 'dropi');
  assert(dropi.pair.channel === 'dropi' && dropi.message.includes('Dropi'), 'la salida a Dropi queda aparte');
  const factory = api.scan('00004', 'salida', 'fabrica');
  assert(factory.pair.channel === 'fabrica' && factory.message.includes('fábrica'), 'la salida a fábrica queda aparte');

  const oxfordView = api.getReference(oxford.id);
  assert(oxfordView.code === 'OX-40' && oxfordView.inStock === 1, 'la referencia muestra solo lo que sigue en bodega');
  const oxfordStock = api.listPairs({ referenceId: oxford.id, status: 'existencia', pageSize: '50' });
  assert(oxfordStock.total === 1 && !oxfordStock.items.some((item) => item.status === 'salida'), 'al mirar la referencia no aparecen los códigos que ya salieron');

  let accounts = api.accounting();
  assert(
    accounts.paginas.balance === 80000 && accounts.dropi.balance === 80000 && accounts.fabrica.balance === 70000,
    'cada canal debe el precio del par que salió',
  );

  api.addPayment('paginas', 30000, 'Abono transferencia');
  accounts = api.accounting();
  assert(accounts.paginas.paid === 30000 && accounts.paginas.balance === 50000, 'el abono baja el saldo de páginas');

  blocked = false;
  try { api.scan('00001', 'salida', 'paginas'); } catch { blocked = true; }
  assert(blocked, 'un par que ya salió no vuelve a salir');

  const returned = api.scan('1', 'devolucion');
  assert(returned.pair.status === 'prioridad' && returned.pair.channel == null, 'la devolución entra como prioritario y libera el canal');
  accounts = api.accounting();
  assert(accounts.paginas.balance === -30000, 'la devolución reversa el cargo y el abono queda a favor');

  blocked = false;
  try { api.scan('00001', 'devolucion'); } catch { blocked = true; }
  assert(blocked, 'un prioritario no se devuelve otra vez');

  const leftAgain = api.scan('00001', 'salida', 'paginas');
  assert(leftAgain.pair.status === 'salida' && leftAgain.message.includes('prioritario'), 'el prioritario puede salir');
  const backAgain = api.scan('00001', 'devolucion');
  assert(backAgain.pair.status === 'prioridad', 'puede devolverse de nuevo como prioritario');
  accounts = api.accounting();
  assert(
    accounts.paginas.balance === -30000 && accounts.dropi.balance === 80000 && accounts.fabrica.balance === 70000,
    'Dropi y fábrica no se mezclan con el saldo de páginas',
  );

  api.confirmLabels([backAgain.pair.id]);
  blocked = false;
  try { api.confirmLabels([backAgain.pair.id]); } catch { blocked = true; }
  assert(blocked, 'no reimprime el mismo código sin novedad');

  const incident = api.createIncident('00001', 'La etiqueta se mojó en bodega');
  assert(incident.pair.canPrint === true, 'la novedad autoriza reimprimir el mismo código');
  api.confirmLabels([backAgain.pair.id]);
  const after = api.lookup('00001');
  assert(after.canPrint === false && after.qrCode === '00001', 'sigue siendo el mismo código y queda cerrado');

  const stock = api.listPairs({ status: 'prioridad', q: '00001' });
  assert(stock.items.length === 1 && stock.items[0].status === 'prioridad', 'el inventario muestra el prioritario');

  const grid = api.bodega();
  const oxfordRow = grid.rows.find((row) => row.id === oxford.id);
  assert(oxfordRow.stockBySize['40'] === 1 && oxfordRow.stockBySize['41'] === 1, 'la bodega suma un par por talla 40 y 41');
  assert(oxfordRow.inStock === 2 && oxfordRow.stockValue === 160000, 'el valor de la referencia es precio por existencia');
  assert(grid.totals.pairs === 2 && grid.totals.value === 160000, 'el total de bodega suma las referencias con existencia');

  const buffer = Buffer.from(await buildWorkbook(api.reportDataset()));
  assert(buffer.subarray(0, 2).toString() === 'PK', 'el informe Excel es un archivo válido');

  const moreStock = api.addStock(oxford.id, { 40: 2 }, 'Factura 11');
  assert(moreStock.from === '00005' && moreStock.to === '00006', 'un ingreso nuevo no reutiliza códigos que ya existían');

  const beforeExcel = api.lookup('00002');
  assert(beforeExcel.status === 'salida' && beforeExcel.channel === 'dropi', 'el par de Dropi sigue fuera antes de Exel');
  const scanned = api.excelScan('00002', 'Dropi');
  assert(scanned.pair.qrCode === '00002' && scanned.suggested.salePrice === 80000, 'Exel trae el precio al escanear sin mover inventario');
  assert(api.lookup('00002').status === 'salida', 'el escaneo de Exel no cambia el estado del par');
  let excel = api.createExcelOrder({
    sheet: 'Dropi',
    guideNumber: 'G-100',
    firstName: 'Ana',
    lastName: 'Rojas',
    phone: '3001234567',
    transport: 'Interrapidisimo',
    advisor: 'Laura',
    shipStatus: 'Enviado',
    city: 'Medellín',
    department: 'Antioquia',
    costPrice: 20000,
    salePrice: 80000,
    shippingPrice: 10000,
    orderDate: '2026-11-12',
    pairId: scanned.pair.id,
  });
  assert(excel.summary.count === 1 && excel.summary.totalProfit === 50000, 'Exel calcula ganancia como venta - fabricación - envío');
  assert(excel.summary.orders[0].city === 'Medellín' && excel.summary.orders[0].department === 'Antioquia', 'Exel guarda ciudad y departamento');
  assert(excel.summary.orders[0].phone === '3001234567', 'Exel guarda el celular del cliente');
  const withRefs = api.createExcelOrder({
    sheet: 'Articos',
    guideNumber: 'G-REF',
    firstName: 'Luis',
    lastName: 'Pérez',
    transport: 'TCC',
    advisor: 'Laura',
    shipStatus: 'Enviado',
    city: 'Bogotá, D.C.',
    department: 'Bogotá, D.C.',
    salePrice: 200000,
    shippingPrice: 10000,
    orderDate: '2026-11-13',
    refs: [{ referenceId: oxford.id, pairs: 2, size: '40' }],
  });
  assert(
    withRefs.summary.orders[0].costPrice === 160000
      && withRefs.summary.orders[0].refs.length === 1
      && withRefs.summary.orders[0].refs[0].size === '40'
      && withRefs.summary.orders[0].refs[0].pairs === 2
      && withRefs.summary.orders[0].refs[0].pairCodes.length === 0,
    'Exel suma fabricación sin anexar códigos de bodega (anexión desactivada)',
  );
  api.deleteExcelOrder(withRefs.summary.orders[0].id);
  const again = api.excelScan('00002', 'Dropi');
  assert(again.person?.firstName === 'Ana' && again.suggested.lastName === 'Rojas', 'el segundo escaneo trae los datos de la persona');
  assert(again.person?.phone === '3001234567' || again.suggested.phone === '3001234567', 'el escaneo también trae el celular guardado');
  excel = api.updateExcelOrder(excel.summary.orders[0].id, { shipStatus: 'Entregado' });
  assert(excel.summary.orders[0].shipStatus === 'Entregado', 'se puede actualizar el estado de envío en Exel');
  excel = api.updateExcelOrder(excel.summary.orders[0].id, { shipStatus: 'Devolución' });
  assert(
    excel.summary.orders[0].profit === -10000 && excel.summary.totalProfit === -10000,
    'en devolución la ganancia resta solo el envío al total',
  );
  excel = api.updateExcelOrder(excel.summary.orders[0].id, { shipStatus: 'Enviado' });
  assert(excel.summary.orders[0].profit === 50000, 'al quitar devolución vuelve la ganancia normal');
  excel = api.deleteExcelOrder(excel.summary.orders[0].id);
  assert(excel.summary.count === 0, 'se puede borrar un pedido de Exel');
  assert(api.lookup('00002').status === 'salida' && api.accounting().dropi.balance === 80000, 'Exel no altera saldos ni pares al borrar');

  const beforeRev = api.revision().revision;
  api.createExcelOrder({
    sheet: 'Evalook',
    guideNumber: 'G-200',
    firstName: 'Luis',
    lastName: 'Perez',
    transport: 'TCC',
    advisor: 'Maria',
    shipStatus: 'Enviado',
    costPrice: 10000,
    salePrice: 40000,
    shippingPrice: 5000,
    orderDate: '2026-11-12',
  });
  const afterRev = api.revision().revision;
  assert(beforeRev !== afterRev && Boolean(afterRev), 'cada cambio de Exel publica una revisión para sincronizar sesiones');
  api.deleteExcelOrder(api.excelData('Evalook').summary.orders[0].id);

  const luci = api.createExcelOrder({
    sheet: 'Luci Bot',
    guideNumber: 'LB-1',
    firstName: 'Camila',
    lastName: 'Lopez',
    customId: '',
    transport: 'Envia',
    advisor: 'Luci Bot',
    shipStatus: 'Enviado',
    costPrice: 12000,
    salePrice: 50000,
    shippingPrice: 8000,
    orderDate: '2026-11-12',
  });
  assert(luci.currentSheet === 'Luci Bot' && luci.summary.count === 1, 'existe la hoja Luci Bot para digitalizar');
  assert(luci.summary.orders[0].customId === '', 'Luci Bot crea el ID vacío');
  const luciUpdated = api.updateExcelOrder(luci.summary.orders[0].id, { customId: 'LB-9001' });
  assert(luciUpdated.summary.orders[0].customId === 'LB-9001', 'Luci Bot permite poner el ID después');
  api.deleteExcelOrder(luciUpdated.summary.orders[0].id);

  const {
    SAMPLE_ORDER_CAPTURE_TEXT,
    SAMPLE_ORDER_CAPTURE_TEXT_CITY_DATE_LEAK,
    SAMPLE_ORDER_CAPTURE_TEXT_JUNK_LOCATION,
    SAMPLE_ORDER_CAPTURE_TEXT_PRODUCTS_MULTILINE,
    SAMPLE_ORDER_CAPTURE_TEXT_TWO_PAIRS_MULTILINE,
    SAMPLE_ORDER_CAPTURE_TEXT_TWO_PAIRS_ONE_LABEL,
    SAMPLE_ORDER_CAPTURE_TEXT_VIVES,
    analyzeOrderCaptureText,
    canonicalizeCaptureModel,
    colorsMatchCapture,
    isJunkCity,
    isPlausibleDepartment,
    mapCaptureShipStatus,
    matchCaptureCatalogReference,
    normalizeCaptureText,
    parseOrderCaptureText,
    scoreCaptureParse,
    splitPersonName,
  } = await import('../src/orderCaptureParse.ts');
  assert(splitPersonName('María Sandoval').firstName === 'María' && splitPersonName('María Sandoval').lastName === 'Sandoval', 'nombre 2 partes');
  assert(splitPersonName('María Juana Sandoval').firstName === 'María Juana' && splitPersonName('María Juana Sandoval').lastName === 'Sandoval', 'nombre 3 partes');
  assert(splitPersonName('María Juana Sandoval Vergel').firstName === 'María Juana' && splitPersonName('María Juana Sandoval Vergel').lastName === 'Sandoval Vergel', 'nombre 4 partes');
  assert(mapCaptureShipStatus('EN PROCESAMIENTO') === 'Enviado', 'procesamiento → Enviado');
  assert(mapCaptureShipStatus('INTENTO DE ENTREGA') === 'Problema', 'intento → Problema');
  assert(mapCaptureShipStatus('ENTREGADO') === 'Entregado', 'entregado → Entregado');
  assert(mapCaptureShipStatus('DEVOLUCION') === 'Devolución', 'devolución → Devolución');
  const capture = parseOrderCaptureText(SAMPLE_ORDER_CAPTURE_TEXT);
  assert(capture.firstName === 'José María' && capture.lastName === 'Díaz Sáenz', 'captura parte nombres correctamente');
  assert(capture.phone === '3122675759', 'captura lee el celular');
  assert(capture.guideNumber === '240067014985', 'captura lee la guía');
  assert(capture.transport === 'Interrapidisimo', 'captura normaliza transportadora');
  assert(capture.shipStatus === 'Enviado', 'captura mapea estatus a Enviado');
  assert(capture.salePrice === 200000 && capture.shippingPrice === 29570, 'captura lee venta y envío');
  assert(capture.products.length === 2 && capture.products[0].size === '41', 'captura lee referencias y tallas');
  assert(capture.products[0].code === 'AIR-FLEX', 'FLEX-AIR canónica a AIR-FLEX (solo productos)');
  assert(/sincelejo/i.test(capture.city) && /sucre/i.test(capture.department), 'ciudad Sincelejo - Sucre');
  const captureVives = parseOrderCaptureText(SAMPLE_ORDER_CAPTURE_TEXT_VIVES);
  assert(captureVives.transport === 'Interrapidisimo', 'captura VIVES elige Interrapidisimo');
  assert(captureVives.shipStatus === 'Entregado', 'captura VIVES pone Entregado');
  assert(captureVives.orderDate === '2026-11-20', 'captura VIVES usa fecha de la orden');
  assert(captureVives.firstName === 'JORGE ENRIQUE' && captureVives.lastName === 'PABON GOMEZ', 'header VIVES no se rompe con refs');
  assert(/sabaneta/i.test(captureVives.city) && /antioquia/i.test(captureVives.department), 'ciudad VIVES intacta');
  const captureCityLeak = parseOrderCaptureText(SAMPLE_ORDER_CAPTURE_TEXT_CITY_DATE_LEAK);
  assert(/cartagena/i.test(captureCityLeak.city) && !/fecha/i.test(captureCityLeak.city), 'ciudad Cartagena sin Fecha');
  assert(/^bolivar$/i.test(captureCityLeak.department.trim()), 'departamento solo BOLIVAR');
  assert(captureCityLeak.firstName === 'ARMANDO RODRIGUEZ' && captureCityLeak.lastName === 'SUACHE', 'nombre 3 partes intacto');
  // Prefijo de catálogo: "CARTAGENA" debe poder enlazar con "Cartagena de Indias"
  assert(
    normalizeCaptureText('Cartagena de Indias').startsWith(`${normalizeCaptureText(captureCityLeak.city)} `),
    'CARTAGENA es prefijo de Cartagena de Indias',
  );
  assert(captureVives.products.length === 2 && captureVives.products[0].code === 'VIVES', 'captura VIVES lee refs con /');
  assert(captureVives.products[0].size === '41' && captureVives.products[0].color.includes('ARENA'), 'captura VIVES lee talla y color');
  assert(canonicalizeCaptureModel('CALZADO VIVES') === 'VIVES', 'alias CALZADO VIVES → VIVES');
  assert(canonicalizeCaptureModel('CALZADO LINNER') === 'LINNER', 'alias CALZADO LINNER → LINNER');
  assert(canonicalizeCaptureModel('FLEX-AIR') === 'AIR-FLEX', 'alias FLEX-AIR → AIR-FLEX');
  assert(colorsMatchCapture('AZUL X BLANCO', 'BLANCO X AZUL'), 'color reversible azul/blanco');
  assert(colorsMatchCapture('TODO NEGRO', 'NEGRO'), 'color TODO NEGRO ≈ NEGRO');
  const captureMulti = parseOrderCaptureText(SAMPLE_ORDER_CAPTURE_TEXT_PRODUCTS_MULTILINE);
  assert(captureMulti.firstName === 'JAIME' && captureMulti.lastName === 'RUBIO', 'multilínea no rompe nombres');
  assert(/florida/i.test(captureMulti.city) && /valle/i.test(captureMulti.department), 'Florida - Valle válido');
  assert(captureMulti.products.length >= 6, 'multilínea crea varias refs');
  assert(captureMulti.products.filter((p) => p.code === 'VIVES').length === 2, '2 VIVES');
  assert(captureMulti.products.filter((p) => p.code === 'LINNER').length === 2, '2 LINNER');
  assert(captureMulti.products.filter((p) => p.code === 'AIR-FLEX').length === 2, '2 AIR-FLEX');
  const twoPairs = parseOrderCaptureText(SAMPLE_ORDER_CAPTURE_TEXT_TWO_PAIRS_MULTILINE);
  assert(twoPairs.products.length === 2, 'dos pares VIVES distintos en multilínea');
  assert(twoPairs.products.some((p) => p.size === '39' && /verde\s*oliva/i.test(p.color)), 'par 39 VERDE OLIVA');
  assert(twoPairs.products.some((p) => p.size === '37' && /gris\s*claro/i.test(p.color)), 'par 37 GRIS CLARO');
  assert(/silvania/i.test(twoPairs.city) && /cundinamarca/i.test(twoPairs.department), 'Silvania header intacto con 2 refs');
  assert(twoPairs.firstName === 'CARLOS' && twoPairs.lastName === 'BOHORQUEZ', 'nombre Carlos con 2 refs');
  const twoPairsOneLabel = parseOrderCaptureText(SAMPLE_ORDER_CAPTURE_TEXT_TWO_PAIRS_ONE_LABEL);
  assert(twoPairsOneLabel.products.length === 2, 'dos pares aunque OCR omita el 2.º rótulo de modelo');
  const junkLoc = parseOrderCaptureText(SAMPLE_ORDER_CAPTURE_TEXT_JUNK_LOCATION);
  assert(!junkLoc.city && !junkLoc.department, 'rechaza Pares/Talla/VERDE como ciudad');
  assert(isJunkCity('Pares Talla Precio ref. Subtotal'), 'isJunkCity UI headers');
  assert(!isPlausibleDepartment('VERDE'), 'VERDE no es departamento');
  assert(junkLoc.firstName === 'ARMANDO RODRIGUEZ' && junkLoc.guideNumber === '240065842172', 'junk location no rompe nombre/guía');
  const analyzed = analyzeOrderCaptureText([
    SAMPLE_ORDER_CAPTURE_TEXT_CITY_DATE_LEAK,
    SAMPLE_ORDER_CAPTURE_TEXT_JUNK_LOCATION,
    SAMPLE_ORDER_CAPTURE_TEXT_CITY_DATE_LEAK,
  ]);
  assert(/cartagena/i.test(analyzed.city) && /^bolivar$/i.test(analyzed.department.trim()), 'analyze 3-pass elige ciudad buena');
  assert(analyzed.firstName === 'ARMANDO RODRIGUEZ' && analyzed.lastName === 'SUACHE', 'analyze conserva nombre');
  assert(scoreCaptureParse(analyzed) >= 50, 'analyze score alto con captura buena');
  const catalogRefs = [
    { id: 'r1', code: 'VIVES', name: 'Vives', color: 'VERDE OLIVA' },
    { id: 'r2', code: 'VIVES', name: 'Vives', color: 'NEGRO' },
    { id: 'r3', code: 'LINNER', name: 'Linner', color: 'NEGRO' },
    { id: 'r4', code: 'LINNER', name: 'Linner', color: 'BLANCO X AZUL' },
    { id: 'r5', code: 'AIR-FLEX', name: 'Air Flex', color: 'AZUL X MIEL' },
    { id: 'r6', code: 'AIR-FLEX', name: 'Air Flex', color: 'NEGRO X NARANJA' },
  ];
  assert(matchCaptureCatalogReference(catalogRefs, 'CALZADO VIVES', 'VERDE OLIVA', 'CALZADO VIVES')?.id === 'r1', 'match VIVES.verde oliva');
  assert(matchCaptureCatalogReference(catalogRefs, 'LINNER', 'AZUL X BLANCO', 'CALZADO LINNER')?.id === 'r4', 'match LINNER color al revés');
  assert(matchCaptureCatalogReference(catalogRefs, 'FLEX-AIR', 'MIEL X AZUL', 'FLEX-AIR')?.id === 'r5', 'match AIR-FLEX color reversible');
  assert(matchCaptureCatalogReference(catalogRefs, 'LINNER', 'TODO NEGRO', 'CALZADO LINNER')?.id === 'r3', 'match LINNER todo negro');

  const {
    __setCarriersCacheForTests,
    buildTestCarriersBuffer,
    levelFromRate,
    levelFromRgb,
    parseCarriersBuffer,
  } = await import('./carriers.js');

  assert(levelFromRate(0.72) === 'alto', 'tasa >70% es alto');
  assert(levelFromRate(0.677) === 'medio', 'tasa 65–69.9% es medio');
  assert(levelFromRate(0.55) === 'bajo', 'tasa <65% es bajo');
  assert(levelFromRate(0) === 'no', 'tasa 0 se oculta');
  assert(levelFromRgb({ r: 176, g: 221, b: 127 }) === 'alto', 'verde RGB es alto');
  assert(levelFromRgb({ r: 255, g: 217, b: 102 }) === 'medio', 'amarillo RGB es medio');
  assert(levelFromRgb({ r: 255, g: 0, b: 0 }) === 'bajo', 'rojo RGB es bajo');
  assert(levelFromRgb({ r: 180, g: 180, b: 180 }) === 'no', 'gris RGB se oculta');

  const carriersBuf = await buildTestCarriersBuffer();
  const parsedCarriers = await parseCarriersBuffer(carriersBuf);
  __setCarriersCacheForTests({
    at: Date.now(),
    cities: parsedCarriers.cities,
    cityNames: parsedCarriers.cityNames,
    warning: null,
  });
  const bogota = parsedCarriers.cities.get('BOGOTA');
  assert(Boolean(bogota), 'el buffer de prueba incluye Bogotá');
  const envia = bogota.carriers.find((item) => item.name === 'Envía');
  assert(envia?.level === 'medio', 'Bogotá trae Envía en nivel medio');
  assert(!bogota.carriers.some((item) => item.name === 'Wilog'), 'Bogotá no lista Wilog si va en gris');
  assert(!bogota.carriers.some((item) => item.name === 'De Rocha'), 'Bogotá no lista De Rocha si va en gris');
  assert(bogota.carriers[0].level === 'alto', 'las transportadoras se ordenan alto → medio → bajo');
  __setCarriersCacheForTests(null);

  const saved = new DatabaseSync(file, { readOnly: true });
  const onDisk = Number(saved.prepare(`SELECT COUNT(*) AS n FROM pairs`).get().n);
  const stockOnDisk = Number(saved.prepare(`SELECT COUNT(*) AS n FROM pairs WHERE status IN ('inventario', 'prioridad')`).get().n);
  saved.close();
  assert(onDisk === 6 && stockOnDisk === 4, 'los pares quedan guardados en el archivo SQL local');
  console.log('ALL PASSED');
} finally {
  closeDb();
  fs.rmSync(file, { force: true });
}
