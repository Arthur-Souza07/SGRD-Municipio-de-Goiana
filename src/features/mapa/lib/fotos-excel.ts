import JSZip from 'jszip';
import type { FotoAnexada } from './familias';

interface QuadroFotograficoExcel {
  celula: string;
  coluna: number;
  linha: number;
  largura: number;
  altura: number;
}

// Dimensões em EMU dos seis quadros mesclados no modelo XLSM.
export const QUADROS_FOTOGRAFICOS_EXCEL: readonly QuadroFotograficoExcel[] = [
  { celula: 'A185', coluna: 0, linha: 184, largura: 5_191_125, altura: 3_429_000 },
  { celula: 'D185', coluna: 3, linha: 184, largura: 4_848_225, altura: 3_429_000 },
  { celula: 'A186', coluna: 0, linha: 185, largura: 5_191_125, altura: 3_429_000 },
  { celula: 'D186', coluna: 3, linha: 185, largura: 4_848_225, altura: 3_429_000 },
  { celula: 'A187', coluna: 0, linha: 186, largura: 5_191_125, altura: 3_429_000 },
  { celula: 'D187', coluna: 3, linha: 186, largura: 4_848_225, altura: 3_429_000 },
];

export const QUADRO_FACHADA_EXCEL: QuadroFotograficoExcel = {
  celula: 'D9',
  coluna: 3,
  linha: 8,
  largura: 4_848_225,
  altura: 3_705_225,
};

export const QUADRO_MAPA_EXCEL: QuadroFotograficoExcel = {
  celula: 'A9',
  coluna: 0,
  linha: 8,
  largura: 5_191_125,
  altura: 3_705_225,
};

const LARGURAS_COLUNAS_EMU = [
  1_895_475, 1_695_450, 1_600_200, 638_175, 847_725, 1_438_275, 561_975, 1_362_075,
];

async function prepararFotoParaExcel(foto: FotoAnexada): Promise<{
  dados: ArrayBuffer;
  largura: number;
  altura: number;
}> {
  try {
    const resposta = await fetch(foto.dadosBase64);
    if (!resposta.ok) throw new Error('Não foi possível ler o arquivo da foto.');
    const imagem = await createImageBitmap(await resposta.blob());
    try {
      const escala = Math.min(1, 1600 / Math.max(imagem.width, imagem.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(imagem.width * escala));
      canvas.height = Math.max(1, Math.round(imagem.height * escala));
      const contexto = canvas.getContext('2d');
      if (!contexto) throw new Error('Não foi possível preparar a imagem.');
      contexto.fillStyle = '#fff';
      contexto.fillRect(0, 0, canvas.width, canvas.height);
      contexto.drawImage(imagem, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((resultado) => {
          if (resultado) resolve(resultado);
          else reject(new Error('Não foi possível converter a imagem para o Excel.'));
        }, 'image/jpeg', 0.82);
      });

      return {
        dados: await blob.arrayBuffer(),
        largura: canvas.width,
        altura: canvas.height,
      };
    } finally {
      imagem.close();
    }
  } catch (error) {
    const detalhe = error instanceof Error ? error.message : 'erro desconhecido';
    throw new Error(`Não foi possível incluir a foto "${foto.nome}" no Excel: ${detalhe}`, {
      cause: error,
    });
  }
}

function escaparAtributoXml(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function adicionarFotosAoExcel(
  arrayBuffer: ArrayBuffer,
  fotos: FotoAnexada[],
  fotosFachada: FotoAnexada[] = [],
  mapaLocalizacao?: FotoAnexada,
): Promise<ArrayBuffer> {
  if (fotos.length > QUADROS_FOTOGRAFICOS_EXCEL.length) {
    throw new Error('O modelo do Excel possui seis quadros para fotos; remova as imagens excedentes.');
  }
  if (fotosFachada.length > 1) {
    throw new Error('O modelo do Excel possui um quadro para a foto da fachada.');
  }
  if (!fotos.length && !fotosFachada.length && !mapaLocalizacao) return arrayBuffer;

  const zip = await JSZip.loadAsync(arrayBuffer);
  const drawingPath = 'xl/drawings/drawing1.xml';
  const relsPath = 'xl/drawings/_rels/drawing1.xml.rels';
  const contentTypesPath = '[Content_Types].xml';
  const drawingEntry = zip.file(drawingPath);
  const relsEntry = zip.file(relsPath);
  const contentTypesEntry = zip.file(contentTypesPath);
  if (!drawingEntry || !relsEntry || !contentTypesEntry) {
    throw new Error('O modelo do Excel não contém a área necessária para inserir fotos.');
  }

  let drawingXml = await drawingEntry.async('string');
  let relsXml = await relsEntry.async('string');
  let contentTypesXml = await contentTypesEntry.async('string');
  if (!drawingXml.includes('</xdr:wsDr>') || !relsXml.includes('</Relationships>')) {
    throw new Error('A estrutura de imagens do modelo do Excel está inválida.');
  }

  const relIds = [...relsXml.matchAll(/\bId="rId(\d+)"/g)].map((match) => Number(match[1]));
  const shapeIds = [...drawingXml.matchAll(/<xdr:cNvPr\b[^>]*\bid="(\d+)"/g)]
    .map((match) => Number(match[1]));
  let nextRelId = Math.max(0, ...relIds) + 1;
  let nextShapeId = Math.max(0, ...shapeIds) + 1;
  const imagens: Array<{
    foto: FotoAnexada;
    quadro: QuadroFotograficoExcel;
    nome: string;
    arquivo: string;
  }> = [
    ...fotos.map((foto, index) => ({
      foto,
      quadro: QUADROS_FOTOGRAFICOS_EXCEL[index],
      nome: `Registro fotográfico ${index + 1}`,
      arquivo: `registro-fotografico-${index + 1}`,
    })),
    ...fotosFachada.map((foto) => ({
      foto,
      quadro: QUADRO_FACHADA_EXCEL,
      nome: 'Fachada do imóvel',
      arquivo: 'fachada-imovel',
    })),
    ...(mapaLocalizacao
      ? [{
          foto: mapaLocalizacao,
          quadro: QUADRO_MAPA_EXCEL,
          nome: 'Mapa de localização',
          arquivo: 'mapa-localizacao',
        }]
      : []),
  ];

  for (const item of imagens) {
    const { foto, quadro } = item;
    const imagem = await prepararFotoParaExcel(foto);
    let mediaPath = `xl/media/${item.arquivo}.jpeg`;
    let sufixo = 1;
    while (zip.file(mediaPath)) {
      mediaPath = `xl/media/${item.arquivo}-${sufixo}.jpeg`;
      sufixo += 1;
    }

    const relationshipId = `rId${nextRelId}`;
    nextRelId += 1;
    const margemEmu = 100_000;
    const larguraMaximaEmu = quadro.largura - margemEmu * 2;
    const alturaMaximaEmu = quadro.altura - margemEmu * 2;
    const escala = Math.min(
      larguraMaximaEmu / imagem.largura,
      alturaMaximaEmu / imagem.altura,
    );
    const larguraEmu = Math.round(imagem.largura * escala);
    const alturaEmu = Math.round(imagem.altura * escala);
    let indiceColuna = quadro.coluna;
    let deslocamentoColuna = Math.round((quadro.largura - larguraEmu) / 2);
    while (deslocamentoColuna >= LARGURAS_COLUNAS_EMU[indiceColuna]) {
      deslocamentoColuna -= LARGURAS_COLUNAS_EMU[indiceColuna];
      indiceColuna += 1;
    }
    const indiceLinha = quadro.linha;
    const deslocamentoLinha = Math.round((quadro.altura - alturaEmu) / 2);
    const nomeFoto = escaparAtributoXml(foto.nome);
    const nomeImagem = escaparAtributoXml(item.nome);

    zip.file(mediaPath, imagem.dados);
    relsXml = relsXml.replace(
      '</Relationships>',
      `<Relationship Id="${relationshipId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaPath.split('/').pop()}"/></Relationships>`,
    );
    drawingXml = drawingXml.replace(
      '</xdr:wsDr>',
      `<xdr:oneCellAnchor><xdr:from><xdr:col>${indiceColuna}</xdr:col><xdr:colOff>${deslocamentoColuna}</xdr:colOff><xdr:row>${indiceLinha}</xdr:row><xdr:rowOff>${deslocamentoLinha}</xdr:rowOff></xdr:from><xdr:ext cx="${larguraEmu}" cy="${alturaEmu}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${nextShapeId}" name="${nomeImagem}" descr="${nomeFoto}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relationshipId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${larguraEmu}" cy="${alturaEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`,
    );
    nextShapeId += 1;
  }

  if (!/<Default\b[^>]*Extension="jpeg"/i.test(contentTypesXml)) {
    contentTypesXml = contentTypesXml.replace(
      '</Types>',
      '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>',
    );
  }

  zip.file(drawingPath, drawingXml);
  zip.file(relsPath, relsXml);
  zip.file(contentTypesPath, contentTypesXml);
  return zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
