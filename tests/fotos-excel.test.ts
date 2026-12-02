import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import { adicionarFotosAoExcel } from '../src/features/mapa/lib/fotos-excel';
import { removerColunaResumoExcel } from '../src/features/mapa/lib/planilha-excel';

test('remove o conteúdo, link e coluna de resumo do XLSM sem afetar o modelo', async () => {
  const template = await readFile(join(process.cwd(), 'public', 'MODELO (1).xlsm'));
  const templateArrayBuffer = template.buffer.slice(
    template.byteOffset,
    template.byteOffset + template.byteLength,
  );
  const resultado = await removerColunaResumoExcel(templateArrayBuffer);
  const zip = await JSZip.loadAsync(resultado);
  const sheet = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
  const sheetRelationships = await zip.file('xl/worksheets/_rels/sheet1.xml.rels')?.async('string');

  assert.ok(sheet);
  assert.ok(sheetRelationships);
  assert.doesNotMatch(sheet, /<c\b[^>]*\br="I\d+"/);
  assert.doesNotMatch(sheet, /<c\b[^>]*\br="N10"/);
  assert.match(sheet, /<c\b[^>]*\br="M10"/);
  assert.match(sheet, /<dimension ref="A1:M187"\/>/);
  assert.match(sheet, /<selection activeCell="L5" sqref="L5"\/>/);
  assert.match(sheet, /<col min="9" max="16384" width="9\.140625" style="1"\/>/);
  assert.doesNotMatch(sheet, /width="19\.140625"/);
  assert.doesNotMatch(sheet, /<hyperlink\b[^>]*\bref="I\d+"/);
  assert.doesNotMatch(sheetRelationships, /\/hyperlink"/);
  assert.match(sheet, /<c r="A1"/);
  assert.match(sheet, /<mergeCell ref="A160:H160"\/>/);
  assert.ok(zip.file('xl/drawings/drawing1.xml'));
  assert.ok(zip.file('xl/vbaProject.bin'));
});

test('inclui fotos como imagens na área fotográfica do modelo XLSM', async () => {
  const template = await readFile(join(process.cwd(), 'public', 'MODELO (1).xlsm'));
  const templateArrayBuffer = template.buffer.slice(
    template.byteOffset,
    template.byteOffset + template.byteLength,
  );
  const originais = {
    fetch: globalThis.fetch,
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    createImageBitmap: Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap'),
  };
  let imagemFechada = false;

  globalThis.fetch = async () => new Response(new Blob(['original']));
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    value: async () => ({
      width: 1200,
      height: 800,
      close: () => { imagemFechada = true; },
    }),
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          fillStyle: '',
          fillRect: () => {},
          drawImage: () => {},
        }),
        toBlob: (callback: (blob: Blob) => void) => callback(new Blob(['jpeg-data'])),
      }),
    },
  });

  try {
    const fotos = Array.from({ length: 6 }, (_, index) => ({
      nome: index === 0 ? 'fachada & entrada.jpg' : `foto-${index + 1}.jpg`,
      tipo: 'image/jpeg',
      tamanho: 7,
      dadosBase64: 'data:image/jpeg;base64,b3JpZ2luYWw=',
    }));
    const fotoFachada = {
      nome: 'fachada-principal.jpg',
      tipo: 'image/jpeg',
      tamanho: 7,
      dadosBase64: 'data:image/jpeg;base64,b3JpZ2luYWw=',
    };
    const mapaLocalizacao = {
      nome: 'mapa-localizacao.jpg',
      tipo: 'image/jpeg',
      tamanho: 7,
      dadosBase64: 'data:image/jpeg;base64,b3JpZ2luYWw=',
    };
    const resultado = await adicionarFotosAoExcel(
      templateArrayBuffer,
      fotos,
      [fotoFachada],
      mapaLocalizacao,
    );
    const zip = await JSZip.loadAsync(resultado);
    const drawing = await zip.file('xl/drawings/drawing1.xml')?.async('string');
    const relationships = await zip.file('xl/drawings/_rels/drawing1.xml.rels')?.async('string');
    const image = await zip.file('xl/media/registro-fotografico-1.jpeg')?.async('string');
    const imageFachada = await zip.file('xl/media/fachada-imovel.jpeg')?.async('string');
    const imageMapa = await zip.file('xl/media/mapa-localizacao.jpeg')?.async('string');
    const anchors = [...(drawing || '').matchAll(/<xdr:oneCellAnchor>([\s\S]*?)<\/xdr:oneCellAnchor>/g)];
    const positions = anchors.slice(-8).map(([, anchor]) => {
      const coluna = anchor.match(/<xdr:col>(\d+)<\/xdr:col>/)?.[1];
      const linha = anchor.match(/<xdr:row>(\d+)<\/xdr:row>/)?.[1];
      return `${coluna}:${linha}`;
    });

    assert.ok(drawing?.includes('name="Registro fotográfico 1"'));
    assert.ok(drawing?.includes('name="Fachada do imóvel"'));
    assert.ok(drawing?.includes('name="Mapa de localização"'));
    assert.ok(drawing?.includes('descr="fachada &amp; entrada.jpg"'));
    assert.deepEqual(positions, ['0:184', '3:184', '0:185', '3:185', '0:186', '3:186', '3:8', '0:8']);
    assert.ok(relationships?.includes('Target="../media/registro-fotografico-1.jpeg"'));
    assert.ok(relationships?.includes('Target="../media/fachada-imovel.jpeg"'));
    assert.ok(relationships?.includes('Target="../media/mapa-localizacao.jpeg"'));
    assert.equal(image, 'jpeg-data');
    assert.equal(imageFachada, 'jpeg-data');
    assert.equal(imageMapa, 'jpeg-data');
    assert.equal(anchors.length, 8);
    assert.ok(zip.file('xl/vbaProject.bin'));
    assert.equal(imagemFechada, true);
  } finally {
    globalThis.fetch = originais.fetch;
    if (originais.document) {
      Object.defineProperty(globalThis, 'document', originais.document);
    } else {
      Reflect.deleteProperty(globalThis, 'document');
    }
    if (originais.createImageBitmap) {
      Object.defineProperty(globalThis, 'createImageBitmap', originais.createImageBitmap);
    } else {
      Reflect.deleteProperty(globalThis, 'createImageBitmap');
    }
  }
});

test('rejeita exportação com mais de seis fotos em vez de omitir imagens', async () => {
  await assert.rejects(
    adicionarFotosAoExcel(new ArrayBuffer(0), Array.from({ length: 7 }, (_, index) => ({
      nome: `foto-${index}.jpg`,
      tipo: 'image/jpeg',
      tamanho: 0,
      dadosBase64: '',
    }))),
    /seis quadros para fotos/,
  );
});

test('rejeita mais de uma foto da fachada porque o modelo tem um único quadro', async () => {
  const fotosFachada = Array.from({ length: 2 }, (_, index) => ({
    nome: `fachada-${index}.jpg`,
    tipo: 'image/jpeg',
    tamanho: 0,
    dadosBase64: '',
  }));
  await assert.rejects(
    adicionarFotosAoExcel(new ArrayBuffer(0), [], fotosFachada),
    /um quadro para a foto da fachada/,
  );
});
