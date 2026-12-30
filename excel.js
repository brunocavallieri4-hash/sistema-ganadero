// Genera el Excel del stock (.xlsx = XML dentro de un zip), sin dependencias.
import { crc32, deflateRawSync } from 'node:zlib';
import { hoy, LISTAS } from './datos.js';

const ESTILO = { normal: 0, encabezado: 1, negrita: 2, fecha: 3, titulo: 4, encabezadoNumero: 5 };
const esc = (v) => String(v).replace(/[^\t\n\r\x20-퟿-�\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const columna = (i) => String.fromCharCode(65 + i);

const celda = (v, estilo = 'normal') => ({ v, s: ESTILO[estilo] });
const fechaCelda = (f) => (f ? celda(Date.parse(`${f}T00:00:00Z`) / 86400000 + 25569, 'fecha') : celda(''));

function hojaXml({ filas, anchos, fijar, filtro, unaPagina }) {
  const cuerpo = filas.map((fila, i) => `<row r="${i + 1}">${fila.map((c, j) => {
    const { v, s } = typeof c === 'object' ? c : celda(c);
    const ref = `r="${columna(j)}${i + 1}" s="${s}"`;
    if (v === '' || v === null) return `<c ${ref}/>`;
    return typeof v === 'number' ? `<c ${ref}><v>${v}</v></c>`
      : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
    + `<sheetViews><sheetView workbookViewId="0">${fijar ? `<pane ySplit="${fijar}" topLeftCell="A${fijar + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews>`
    + `<cols>${anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${cuerpo}</sheetData>${filtro ? `<autoFilter ref="${filtro}"/>` : ''}`
    + `<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${unaPagina ? 1 : 0}"/></worksheet>`;
}

function zip(archivos) {
  const partes = [], indice = [];
  let posicion = 0;
  for (const [nombre, texto] of archivos) {
    const n = Buffer.from(nombre), crudo = Buffer.from(texto), datos = deflateRawSync(crudo);
    const comun = Buffer.alloc(26);
    comun.writeUInt16LE(20, 0); comun.writeUInt16LE(0x0800, 2); comun.writeUInt16LE(8, 4);
    comun.writeUInt16LE(0x21, 8); // 1/1/1980
    comun.writeUInt32LE(crc32(crudo), 10); comun.writeUInt32LE(datos.length, 14);
    comun.writeUInt32LE(crudo.length, 18); comun.writeUInt16LE(n.length, 22);
    const final = Buffer.alloc(14);
    final.writeUInt32LE(posicion, 10);
    partes.push(Buffer.from('PK\x03\x04', 'latin1'), comun, n, datos);
    indice.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), comun, final, n);
    posicion += 30 + n.length + datos.length;
  }
  const central = Buffer.concat(indice), fin = Buffer.alloc(22);
  fin.write('PK\x05\x06', 'latin1');
  fin.writeUInt16LE(archivos.length, 8); fin.writeUInt16LE(archivos.length, 10);
  fin.writeUInt32LE(central.length, 12); fin.writeUInt32LE(posicion, 16);
  return Buffer.concat([...partes, central, fin]);
}

function libro(hojas) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const M = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const P = 'http://schemas.openxmlformats.org/package/2006';
  const filtros = hojas.map((h, i) => (h.filtro
    ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${h.nombre}'!${h.filtro.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>` : '')).join('');
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${M}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${M}.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${M}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${hojas.map((h, i) => `<sheet name="${h.nombre}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filtros ? `<definedNames>${filtros}</definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships">${hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${hojas.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC916"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" fontId="2" applyFont="1"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center" horizontal="right"/></xf></cellXfs></styleSheet>`],
    ...hojas.map((h, i) => [`xl/worksheets/sheet${i + 1}.xml`, X + hojaXml(h)]),
  ]);
}

export function excelDeStock(empresa, animales, ubicaciones, bajas, sanidad) {
  const encabezado = (...t) => t.map((x) => celda(x, 'encabezado'));
  const encabezadoNumerico = (primero, ...t) => [celda(primero, 'encabezado'), ...t.map((x) => celda(x, 'encabezadoNumero'))];
  const contar = (lista) => [...LISTAS.tipos.map((t) => lista.filter((a) => a.tipo === t).length), lista.length];
  const fuerte = (fila) => fila.map((v) => celda(v, 'negrita'));
  const bloque = (titulo, opciones, prueba) => [[], encabezadoNumerico(titulo, 'Cantidad'),
    ...opciones.map((o) => [o, animales.filter((a) => prueba(a, o)).length])];

  const resumen = [
    [celda(`Stock de ${empresa}`, 'titulo')],
    [`Al ${hoy().split('-').reverse().join('/')}: ${animales.length} ${animales.length === 1 ? 'animal' : 'animales'}`],
    [],
    encabezadoNumerico('Campo y potrero', ...LISTAS.tipos, 'Total'),
    ...Object.entries(ubicaciones).flatMap(([campo, potreros]) => {
      const delCampo = animales.filter((a) => a.campo === campo);
      return [fuerte([campo, ...contar(delCampo)]),
        ...potreros.map((p) => [`    ${p}`, ...contar(delCampo.filter((a) => a.potrero === p))])];
    }),
    fuerte(['Total', ...contar(animales)]),
    ...bloque('Por sistema', LISTAS.etapas, (a, o) => a.etapa === o),
    ...bloque('Estado de los vientres', LISTAS.estadosVientre, (a, o) => a.etapa === 'Reproducción' && a.estado === o),
    ...bloque('Por color', LISTAS.colores, (a, o) => a.color === o),
    ...bloque('Por raza', LISTAS.razas, (a, o) => a.raza === o),
    ...bloque('Problemas en seguimiento', LISTAS.problemas, (a, o) => a.problemas.includes(o)),
  ];
  const detalle = [
    encabezado('Caravana', 'Color de caravana', 'Sistema', 'Tipo', 'Sexo', 'Color', 'Raza', 'Campo', 'Potrero', 'Problemas', 'Madre', 'Padre',
      'Fecha de nacimiento', 'Kilos al nacer', 'Origen de compra', 'Fecha de compra',
      'Último peso', 'Fecha del peso', 'Ganancia diaria (kg)', 'Llega a la meta',
      'Estado reproductivo', 'Parto probable (con toro a campo: desde)', 'Detalles'),
    ...animales.map((a) => [a.caravana, a.color_caravana, a.etapa, a.tipo, a.sexo, a.color, a.raza, a.campo, a.potrero,
      a.problemasTexto, a.madre, a.padre, fechaCelda(a.fecha_nacimiento), a.peso_nacer, a.origen, fechaCelda(a.fecha_compra),
      a.peso, fechaCelda(a.peso_fecha), a.ganancia, a.listo ? 'Listo' : fechaCelda(a.fecha_meta),
      a.estado, fechaCelda(a.parto_fecha), a.detalles]
      .map((v) => v ?? '')),
  ];
  const salidas = [
    encabezado('Caravana', 'Color de caravana', 'Sistema', 'Tipo', 'Motivo', 'Fecha', 'Kilos de venta', 'Color', 'Raza', 'Último campo', 'Último potrero'),
    ...bajas.map((a) => [a.caravana, a.color_caravana, a.etapa, a.tipo, a.baja_motivo, fechaCelda(a.baja_fecha), a.baja_kilos,
      a.color, a.raza, a.campo, a.potrero].map((v) => v ?? '')),
  ];
  const tratamientos = [
    encabezado('Caravana', 'Color de caravana', 'Tipo', 'Tratamiento', 'Producto', 'Dosis', 'Fecha', 'Próxima fecha'),
    ...sanidad.map((s) => [s.caravana, s.color_caravana, s.tipo, s.tratamiento, s.producto, s.dosis, fechaCelda(s.fecha), fechaCelda(s.proxima)].map((v) => v ?? '')),
  ];
  return libro([
    { nombre: 'Resumen', filas: resumen, anchos: [27, 12, 18, 10, 12, 10, 10, 10, 10, 10], unaPagina: true },
    { nombre: 'Animales', filas: detalle, anchos: [14, 13, 14, 30, 10, 16, 16, 14, 12, 40, 18, 18, 13, 10, 26, 13, 10, 13, 12, 13, 15, 18, 50], fijar: 1, filtro: `A1:W${detalle.length}` },
    { nombre: 'Sanidad', filas: tratamientos, anchos: [14, 13, 30, 17, 26, 16, 13, 13], fijar: 1, filtro: `A1:H${tratamientos.length}` },
    { nombre: 'Bajas', filas: salidas, anchos: [14, 13, 14, 30, 10, 13, 10, 16, 16, 14, 14], fijar: 1, filtro: `A1:K${salidas.length}` },
  ]);
}
