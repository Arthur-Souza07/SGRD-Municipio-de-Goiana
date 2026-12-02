import type { FotoAnexada } from './familias';
import { URL_TILES_OPENSTREETMAP } from './tiles';

const ZOOM_TILES = 19;
const LARGURA_IMAGEM = 840;
const ALTURA_IMAGEM = 600;
const RAIO_ENQUADRAMENTO_METROS = 50;
const CIRCUNFERENCIA_TERRA_METROS = 40_075_016.68557849;
const TAMANHO_TILE = 256;
const LIMITE_CACHE_TILES = 96;

const cacheTiles = new Map<string, Promise<HTMLImageElement>>();

function normalizarIndiceTile(indice: number, quantidade: number): number {
  return ((indice % quantidade) + quantidade) % quantidade;
}

function carregarTile(x: number, y: number): Promise<HTMLImageElement> {
  const quantidadeTiles = 2 ** ZOOM_TILES;
  const indiceX = normalizarIndiceTile(x, quantidadeTiles);
  const chave = `${ZOOM_TILES}/${indiceX}/${y}`;
  const armazenado = cacheTiles.get(chave);
  if (armazenado) {
    cacheTiles.delete(chave);
    cacheTiles.set(chave, armazenado);
    return armazenado;
  }

  const url = URL_TILES_OPENSTREETMAP
    .replace('{z}', String(ZOOM_TILES))
    .replace('{x}', String(indiceX))
    .replace('{y}', String(y));
  const carregamento = new Promise<HTMLImageElement>((resolve, reject) => {
    const imagem = new Image();
    imagem.crossOrigin = 'anonymous';
    imagem.onload = () => resolve(imagem);
    imagem.onerror = () => {
      cacheTiles.delete(chave);
      reject(new Error(`Não foi possível carregar o tile do mapa ${ZOOM_TILES}/${indiceX}/${y}.`));
    };
    imagem.src = url;
  });
  cacheTiles.set(chave, carregamento);
  if (cacheTiles.size > LIMITE_CACHE_TILES) {
    const chaveMaisAntiga = cacheTiles.keys().next().value;
    if (chaveMaisAntiga) cacheTiles.delete(chaveMaisAntiga);
  }
  return carregamento;
}

function projetarCoordenadas(latitude: number, longitude: number) {
  const tamanhoMundo = TAMANHO_TILE * 2 ** ZOOM_TILES;
  const latitudeRad = (latitude * Math.PI) / 180;
  const x = ((longitude + 180) / 360) * tamanhoMundo;
  const y =
    (0.5 -
      Math.log(Math.tan(Math.PI / 4 + latitudeRad / 2)) / (2 * Math.PI)) *
    tamanhoMundo;
  return { x, y };
}

async function desenharTiles(
  canvas: HTMLCanvasElement,
  latitude: number,
  longitude: number,
): Promise<number> {
  const contexto = canvas.getContext('2d');
  if (!contexto) throw new Error('Não foi possível criar o mapa para a planilha.');

  const centro = projetarCoordenadas(latitude, longitude);
  const metrosPorPixelTile =
    (Math.cos((latitude * Math.PI) / 180) * CIRCUNFERENCIA_TERRA_METROS) /
    (TAMANHO_TILE * 2 ** ZOOM_TILES);
  const metrosPorPixelImagem =
    (2 * RAIO_ENQUADRAMENTO_METROS) / ALTURA_IMAGEM;
  const escalaTilePorPixelImagem = metrosPorPixelImagem / metrosPorPixelTile;
  const larguraRecorte = LARGURA_IMAGEM * escalaTilePorPixelImagem;
  const alturaRecorte = ALTURA_IMAGEM * escalaTilePorPixelImagem;
  const esquerda = centro.x - larguraRecorte / 2;
  const topo = centro.y - alturaRecorte / 2;
  const direita = esquerda + larguraRecorte;
  const base = topo + alturaRecorte;
  const primeiraColuna = Math.floor(esquerda / TAMANHO_TILE);
  const ultimaColuna = Math.floor((direita - 1) / TAMANHO_TILE);
  const primeiraLinha = Math.floor(topo / TAMANHO_TILE);
  const ultimaLinha = Math.floor((base - 1) / TAMANHO_TILE);
  const quantidadeTiles = 2 ** ZOOM_TILES;
  const tiles: Array<{ x: number; y: number }> = [];

  for (let y = primeiraLinha; y <= ultimaLinha; y += 1) {
    if (y < 0 || y >= quantidadeTiles) continue;
    for (let x = primeiraColuna; x <= ultimaColuna; x += 1) {
      tiles.push({ x, y });
    }
  }
  if (!tiles.length) throw new Error('Não há tiles disponíveis para a localização da família.');

  const imagens = await Promise.all(
    tiles.map(async ({ x, y }) => ({ x, y, imagem: await carregarTile(x, y) })),
  );

  const minimoX = primeiraColuna * TAMANHO_TILE;
  const minimoY = Math.max(0, primeiraLinha) * TAMANHO_TILE;
  const mosaico = document.createElement('canvas');
  mosaico.width = (ultimaColuna - primeiraColuna + 1) * TAMANHO_TILE;
  mosaico.height =
    (Math.min(ultimaLinha, quantidadeTiles - 1) -
      Math.max(0, primeiraLinha) +
      1) *
    TAMANHO_TILE;
  const contextoMosaico = mosaico.getContext('2d');
  if (!contextoMosaico) throw new Error('Não foi possível compor os tiles do mapa.');

  for (const { x, y, imagem } of imagens) {
    contextoMosaico.drawImage(
      imagem,
      (x - primeiraColuna) * TAMANHO_TILE,
      (y * TAMANHO_TILE) - minimoY,
    );
  }

  contexto.drawImage(
    mosaico,
    esquerda - minimoX,
    topo - minimoY,
    larguraRecorte,
    alturaRecorte,
    0,
    0,
    LARGURA_IMAGEM,
    ALTURA_IMAGEM,
  );
  return metrosPorPixelImagem;
}

function desenharMarcador(contexto: CanvasRenderingContext2D): void {
  contexto.save();
  contexto.shadowColor = 'rgba(0, 0, 0, 0.45)';
  contexto.shadowBlur = 8;
  contexto.beginPath();
  contexto.arc(LARGURA_IMAGEM / 2, ALTURA_IMAGEM / 2, 14, 0, Math.PI * 2);
  contexto.fillStyle = '#c62828';
  contexto.fill();
  contexto.lineWidth = 5;
  contexto.strokeStyle = '#fff';
  contexto.stroke();
  contexto.beginPath();
  contexto.arc(LARGURA_IMAGEM / 2, ALTURA_IMAGEM / 2, 4, 0, Math.PI * 2);
  contexto.fillStyle = '#fff';
  contexto.fill();
  contexto.restore();
}

function desenharEscala(contexto: CanvasRenderingContext2D, metrosPorPixel: number): void {
  const comprimento = RAIO_ENQUADRAMENTO_METROS / metrosPorPixel;
  const esquerda = 24;
  const base = ALTURA_IMAGEM - 26;
  const larguraFundo = comprimento + 32;

  contexto.save();
  contexto.fillStyle = 'rgba(255, 255, 255, 0.9)';
  contexto.fillRect(esquerda - 12, base - 42, larguraFundo, 58);
  contexto.strokeStyle = '#17212b';
  contexto.lineWidth = 4;
  contexto.beginPath();
  contexto.moveTo(esquerda, base);
  contexto.lineTo(esquerda + comprimento, base);
  contexto.moveTo(esquerda, base - 7);
  contexto.lineTo(esquerda, base + 7);
  contexto.moveTo(esquerda + comprimento, base - 7);
  contexto.lineTo(esquerda + comprimento, base + 7);
  contexto.stroke();
  contexto.fillStyle = '#17212b';
  contexto.font = '600 18px Arial, sans-serif';
  contexto.textAlign = 'center';
  contexto.fillText('50 m', esquerda + comprimento / 2, base - 14);
  contexto.restore();
}

function desenharAtribuicao(contexto: CanvasRenderingContext2D): void {
  const texto = '© OpenStreetMap contributors';
  contexto.save();
  contexto.font = '14px Arial, sans-serif';
  contexto.textAlign = 'right';
  contexto.textBaseline = 'bottom';
  const largura = contexto.measureText(texto).width;
  contexto.fillStyle = 'rgba(255, 255, 255, 0.9)';
  contexto.fillRect(
    LARGURA_IMAGEM - largura - 22,
    ALTURA_IMAGEM - 30,
    largura + 14,
    24,
  );
  contexto.fillStyle = '#17212b';
  contexto.fillText(texto, LARGURA_IMAGEM - 12, ALTURA_IMAGEM - 12);
  contexto.restore();
}

export async function gerarMapaLocalizacaoExcel(
  latitude: number,
  longitude: number,
): Promise<FotoAnexada> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -85 ||
    latitude > 85 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('Não é possível gerar o mapa: as coordenadas da família são inválidas.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = LARGURA_IMAGEM;
  canvas.height = ALTURA_IMAGEM;
  const contexto = canvas.getContext('2d');
  if (!contexto) throw new Error('Não foi possível criar a imagem do mapa.');
  contexto.fillStyle = '#fff';
  contexto.fillRect(0, 0, LARGURA_IMAGEM, ALTURA_IMAGEM);

  const metrosPorPixel = await desenharTiles(canvas, latitude, longitude);
  desenharMarcador(contexto);
  desenharEscala(contexto, metrosPorPixel);
  desenharAtribuicao(contexto);

  let dadosBase64: string;
  try {
    dadosBase64 = canvas.toDataURL('image/jpeg', 0.9);
  } catch (error) {
    throw new Error('Não foi possível montar o mapa para o Excel. Verifique a conexão com os tiles.', {
      cause: error,
    });
  }
  return {
    nome: 'Mapa de localização',
    tipo: 'image/jpeg',
    tamanho: dadosBase64.length,
    dadosBase64,
  };
}
