import JSZip from 'jszip';

const COLUNA_REMOVIDA = 9;
const ULTIMA_COLUNA_EXCEL = 16_384;

function indiceColuna(nome: string): number {
  return [...nome.toUpperCase()].reduce(
    (indice, letra) => indice * 26 + letra.charCodeAt(0) - 64,
    0,
  );
}

function nomeColuna(indice: number): string {
  let nome = '';
  let atual = indice;
  while (atual > 0) {
    atual -= 1;
    nome = String.fromCharCode(65 + (atual % 26)) + nome;
    atual = Math.floor(atual / 26);
  }
  return nome;
}

function formatarCelula(
  referencia: RegExpMatchArray,
  coluna: number,
): string {
  return `${referencia[1]}${nomeColuna(coluna)}${referencia[3]}${referencia[4]}`;
}

function deslocarReferencia(referencia: string): string | null {
  const partes = referencia.split(':');
  if (partes.length > 2) return referencia;

  const primeira = partes[0].match(/^(\$?)([A-Z]{1,3})(\$?)(\d+)$/i);
  if (!primeira) return referencia;
  const colunaInicial = indiceColuna(primeira[2]);

  if (partes.length === 1) {
    if (colunaInicial === COLUNA_REMOVIDA) return null;
    return formatarCelula(
      primeira,
      colunaInicial > COLUNA_REMOVIDA ? colunaInicial - 1 : colunaInicial,
    );
  }

  const segunda = partes[1].match(/^(\$?)([A-Z]{1,3})(\$?)(\d+)$/i);
  if (!segunda) return referencia;
  const colunaFinal = indiceColuna(segunda[2]);
  if (colunaInicial === COLUNA_REMOVIDA && colunaFinal === COLUNA_REMOVIDA) {
    return null;
  }

  const novaColunaInicial = colunaInicial < COLUNA_REMOVIDA
    ? colunaInicial
    : COLUNA_REMOVIDA;
  const novaColunaFinal = colunaFinal >= COLUNA_REMOVIDA
    ? colunaFinal - 1
    : colunaFinal;
  if (novaColunaInicial > novaColunaFinal) return null;

  return `${formatarCelula(primeira, novaColunaInicial)}:${formatarCelula(segunda, novaColunaFinal)}`;
}

function deslocarListaReferencias(valor: string): string | null {
  const referencias = valor
    .trim()
    .split(/\s+/)
    .map(deslocarReferencia)
    .filter((referencia): referencia is string => Boolean(referencia));
  return referencias.length ? referencias.join(' ') : null;
}

function deslocarAtributosDeReferencia(xml: string): string {
  return xml.replace(
    /\b(ref|sqref|activeCell|topLeftCell)="([^"]*)"/g,
    (atributo, nome: string, valor: string) => {
      const deslocado = deslocarListaReferencias(valor);
      return deslocado ? `${nome}="${deslocado}"` : atributo;
    },
  );
}

function deslocarReferenciasEmFormula(formula: string): string {
  const literais: string[] = [];
  const protegida = formula.replace(/"(?:[^"]|"")*"/g, (literal) => {
    literais.push(literal);
    return `__LITERAL_${literais.length - 1}__`;
  });
  const comIntervalos = protegida.replace(
    /(^|[^A-Z0-9_.])(\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+)(?![A-Z0-9_])/gi,
    (_trecho, prefixo: string, intervalo: string) => (
      `${prefixo}${deslocarReferencia(intervalo) ?? '#REF!'}`
    ),
  );
  const comCelulas = comIntervalos.replace(
    /(^|[^A-Z0-9_.])(\$?[A-Z]{1,3}\$?\d+)(?![A-Z0-9_])/gi,
    (_trecho, prefixo: string, celula: string) => (
      `${prefixo}${deslocarReferencia(celula) ?? '#REF!'}`
    ),
  );

  return comCelulas.replace(/__LITERAL_(\d+)__/g, (_token, indice: string) => (
    literais[Number(indice)]
  ));
}

function deslocarFormulas(xml: string): string {
  return xml.replace(
    /<(f|formula1|formula2)\b([^>]*)>([\s\S]*?)<\/\1>/g,
    (_tag, nome: string, atributos: string, formula: string) => (
      `<${nome}${atributos}>${deslocarReferenciasEmFormula(formula)}</${nome}>`
    ),
  );
}

function removerHyperlinkDaColuna(
  xml: string,
): { xml: string; idsRelacao: Set<string> } {
  const idsRelacao = new Set<string>();
  const removido = xml.replace(
    /<hyperlink\b[^>]*(?:\/>|>[\s\S]*?<\/hyperlink>)/g,
    (hyperlink) => {
      const referencia = hyperlink.match(/\bref="([^"]+)"/)?.[1];
      if (referencia !== 'I4') return hyperlink;
      const idRelacao = hyperlink.match(/\br:id="([^"]+)"/)?.[1];
      if (idRelacao) idsRelacao.add(idRelacao);
      return '';
    },
  );

  return {
    xml: removido.replace(
      /<hyperlinks>([\s\S]*?)<\/hyperlinks>/g,
      (container, conteudo: string) => (
        /<hyperlink\b/.test(conteudo) ? container : ''
      ),
    ),
    idsRelacao,
  };
}

function deslocarDefinicoesDeColuna(xml: string): string {
  return xml.replace(/<cols>([\s\S]*?)<\/cols>/, (_grupo, conteudo: string) => {
    const colunas = conteudo.replace(/<col\b[^>]*\/>/g, (coluna) => {
      const minimo = Number(coluna.match(/\bmin="(\d+)"/)?.[1]);
      const maximo = Number(coluna.match(/\bmax="(\d+)"/)?.[1]);
      if (!minimo || !maximo || maximo < COLUNA_REMOVIDA) return coluna;

      const atualizarLimites = (novoMinimo: number, novoMaximo: number) => (
        coluna
          .replace(/\bmin="\d+"/, `min="${novoMinimo}"`)
          .replace(/\bmax="\d+"/, `max="${novoMaximo}"`)
      );
      const maximoDeslocado = (indice: number) => (
        indice === ULTIMA_COLUNA_EXCEL ? indice : indice - 1
      );

      if (minimo === COLUNA_REMOVIDA && maximo === COLUNA_REMOVIDA) return '';
      if (minimo < COLUNA_REMOVIDA && maximo === COLUNA_REMOVIDA) {
        return atualizarLimites(minimo, COLUNA_REMOVIDA - 1);
      }
      if (minimo >= COLUNA_REMOVIDA) {
        const novoMinimo = minimo === COLUNA_REMOVIDA
          ? COLUNA_REMOVIDA
          : minimo - 1;
        return atualizarLimites(novoMinimo, maximoDeslocado(maximo));
      }

      const parteEsquerda = atualizarLimites(minimo, COLUNA_REMOVIDA - 1);
      const parteDireita = atualizarLimites(
        COLUNA_REMOVIDA,
        maximoDeslocado(maximo),
      );
      return `${parteEsquerda}${parteDireita}`;
    });
    return `<cols>${colunas}</cols>`;
  });
}

function deslocarCelulas(xml: string): string {
  return xml.replace(
    /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    (celula, atributos: string) => {
      const referencia = atributos.match(/\br="([A-Z]+)(\d+)"/);
      if (!referencia) return celula;
      const coluna = indiceColuna(referencia[1]);
      if (coluna === COLUNA_REMOVIDA) return '';

      const novaColuna = coluna > COLUNA_REMOVIDA ? coluna - 1 : coluna;
      return celula.replace(
        /\br="[A-Z]+\d+"/,
        `r="${nomeColuna(novaColuna)}${referencia[2]}"`,
      );
    },
  );
}

function deslocarExtremosDeIntervalo(xml: string): string {
  return xml.replace(/\bspans="(\d+):(\d+)"/g, (_atributo, minimo: string, maximo: string) => {
    const inicio = Number(minimo);
    const fim = Number(maximo);
    if (inicio === COLUNA_REMOVIDA && fim === COLUNA_REMOVIDA) return '';
    const novoInicio = inicio > COLUNA_REMOVIDA ? inicio - 1 : inicio;
    const novoFim = fim >= COLUNA_REMOVIDA ? fim - 1 : fim;
    return novoInicio <= novoFim ? `spans="${novoInicio}:${novoFim}"` : '';
  });
}

function deslocarColunasDeDesenho(xml: string): string {
  return xml.replace(/<xdr:col>(\d+)<\/xdr:col>/g, (_tag, indice: string) => {
    const coluna = Number(indice);
    return `<xdr:col>${coluna > COLUNA_REMOVIDA - 1 ? coluna - 1 : coluna}</xdr:col>`;
  });
}

function deslocarReferenciasPacote(xml: string): string {
  return deslocarAtributosDeReferencia(
    deslocarExtremosDeIntervalo(
      deslocarCelulas(
        deslocarFormulas(xml),
      ),
    ),
  );
}

export async function removerColunaResumoExcel(arrayBuffer: ArrayBuffer): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  const sheetEntry = zip.file(sheetPath);
  if (!sheetEntry) {
    throw new Error('O modelo do Excel não contém a planilha CAD.');
  }

  let sheetXml = await sheetEntry.async('string');
  const hyperlink = removerHyperlinkDaColuna(sheetXml);
  sheetXml = deslocarReferenciasPacote(hyperlink.xml);
  sheetXml = deslocarDefinicoesDeColuna(sheetXml);
  zip.file(sheetPath, sheetXml);

  if (hyperlink.idsRelacao.size) {
    const relsPath = 'xl/worksheets/_rels/sheet1.xml.rels';
    const relsEntry = zip.file(relsPath);
    if (!relsEntry) {
      throw new Error('O modelo do Excel não contém as relações da planilha CAD.');
    }

    let relsXml = await relsEntry.async('string');
    for (const id of hyperlink.idsRelacao) {
      const idEscapado = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      relsXml = relsXml.replace(
        new RegExp(`<Relationship\\b(?=[^>]*\\bId="${idEscapado}")[^>]*(?:\\/>|>[\\s\\S]*?<\\/Relationship>)`, 'g'),
        '',
      );
    }
    zip.file(relsPath, relsXml);
  }

  for (const path of ['xl/workbook.xml', 'xl/calcChain.xml']) {
    const entry = zip.file(path);
    if (entry) {
      zip.file(path, deslocarReferenciasPacote(await entry.async('string')));
    }
  }

  const drawingPath = 'xl/drawings/drawing1.xml';
  const drawingEntry = zip.file(drawingPath);
  if (drawingEntry) {
    zip.file(drawingPath, deslocarColunasDeDesenho(await drawingEntry.async('string')));
  }

  return zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
