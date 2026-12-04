import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';

interface ArquivoDescoberto {
  nome: string;
  caminhoRelativo: string;
  tamanhoBytes: number;
}

function normalizarTexto(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function resolverSeguro(basePath: string, relativo: string): string | null {
  const baseResolvido = path.resolve(basePath);
  const alvoResolvido = path.resolve(baseResolvido, relativo);
  const baseComSep = baseResolvido.endsWith(path.sep)
    ? baseResolvido
    : `${baseResolvido}${path.sep}`;
  if (alvoResolvido !== baseResolvido && !alvoResolvido.startsWith(baseComSep)) {
    return null;
  }
  return alvoResolvido;
}

async function existeDiretorio(dirPath: string): Promise<boolean> {
  try {
    const stat = await fs.stat(dirPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function encontrarSubpastaFlexivel(
  pastaPai: string,
  candidatos: string[]
): Promise<string | null> {
  if (!(await existeDiretorio(pastaPai))) return null;
  const entradas = await fs.readdir(pastaPai, { withFileTypes: true });
  const alvos = candidatos.map(normalizarTexto).filter(Boolean);

  for (const entrada of entradas) {
    if (!entrada.isDirectory()) continue;
    const nomeNorm = normalizarTexto(entrada.name);
    if (alvos.some(alvo => nomeNorm === alvo || nomeNorm.includes(alvo))) {
      return path.join(pastaPai, entrada.name);
    }
  }
  return null;
}

async function listarArquivos(
  pasta: string | null,
  basePath: string,
  extensoes: string[]
): Promise<ArquivoDescoberto[]> {
  if (!pasta || !(await existeDiretorio(pasta))) return [];
  const entradas = await fs.readdir(pasta, { withFileTypes: true });
  const baseResolvido = path.resolve(basePath);
  const encontrados: ArquivoDescoberto[] = [];

  for (const entrada of entradas) {
    if (!entrada.isFile()) continue;
    if (entrada.name.startsWith('~$') || entrada.name.startsWith('AcquaPlay_Fechamento_')) {
      continue;
    }
    const ext = path.extname(entrada.name).toLowerCase();
    if (!extensoes.includes(ext)) continue;

    const full = path.join(pasta, entrada.name);
    const stat = await fs.stat(full);
    encontrados.push({
      nome: entrada.name,
      caminhoRelativo: path.relative(baseResolvido, full),
      tamanhoBytes: stat.size
    });
  }

  return encontrados.sort((a, b) => a.nome.localeCompare(b.nome));
}

export async function GET() {
  return NextResponse.json({
    defaultBaseDir: process.env.ACQUAPLAY_BASE_DIR || ''
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body?.action as 'escanear' | 'ler' | 'salvar';
    const basePathRaw = String(body?.basePath || process.env.ACQUAPLAY_BASE_DIR || '').trim();

    if (!basePathRaw) {
      return NextResponse.json(
        { error: 'Informe o caminho da pasta raiz Acquaplay (ou configure ACQUAPLAY_BASE_DIR no .env.local).' },
        { status: 400 }
      );
    }

    const baseResolvido = path.resolve(basePathRaw);
    if (!(await existeDiretorio(baseResolvido))) {
      return NextResponse.json(
        { error: `Pasta não encontrada: "${baseResolvido}". Verifique o caminho informado.` },
        { status: 404 }
      );
    }

    if (action === 'escanear') {
      const ano = String(body?.ano || new Date().getFullYear()).trim();
      const mes = String(body?.mes || '').trim();
      const mesApenasNome = mes.split('/')[0]?.trim() || mes;
      const candidatosMes = [mes, mesApenasNome].filter(Boolean);

      const pastaAno = (await encontrarSubpastaFlexivel(baseResolvido, [ano])) || path.join(baseResolvido, ano);
      const pastaAgua = await encontrarSubpastaFlexivel(pastaAno, ['água', 'agua']);
      const pastaGas = await encontrarSubpastaFlexivel(pastaAno, ['gás', 'gas']);

      // 1. Comgás PDFs: <ano>/gás/contas Comgás/<mes> OU ./faturas/<mes> dentro do projeto
      const pastaContasComgas = pastaGas
        ? await encontrarSubpastaFlexivel(pastaGas, ['contas comgas', 'comgas'])
        : null;
      const pastaComgasMes = pastaContasComgas
        ? (await encontrarSubpastaFlexivel(pastaContasComgas, candidatosMes)) || pastaContasComgas
        : null;
      let comgasPdfs = await listarArquivos(pastaComgasMes, baseResolvido, ['.pdf']);

      const pastaFaturasProjeto = path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'faturas');
      const pastaFaturasMes = await encontrarSubpastaFlexivel(pastaFaturasProjeto, candidatosMes);
      if (pastaFaturasMes) {
        const pdfsProjeto = await listarArquivos(pastaFaturasMes, pastaFaturasProjeto, ['.pdf']);
        if (pdfsProjeto.length > 0) {
          comgasPdfs = pdfsProjeto.map(p => ({
            ...p,
            caminhoRelativo: `__PROJETO_FATURAS__:${p.caminhoRelativo}`
          }));
        }
      }

      // 2. Conta Justa (Sérgio): <ano>/água/conta justa/<mes>
      const pastaContaJusta = pastaAgua
        ? await encontrarSubpastaFlexivel(pastaAgua, ['conta justa', 'sergio'])
        : null;
      const pastaContaJustaMes = pastaContaJusta
        ? (await encontrarSubpastaFlexivel(pastaContaJusta, candidatosMes)) || pastaContaJusta
        : null;
      const arquivosContaJusta = await listarArquivos(pastaContaJustaMes, baseResolvido, ['.xlsx', '.xls', '.csv']);
      const sergioGas = arquivosContaJusta.filter(a => normalizarTexto(a.nome).includes('gas'));
      const sergioAgua = arquivosContaJusta.filter(a => !normalizarTexto(a.nome).includes('gas'));

      // 3. Nossos extratos de água: <ano>/água/aqui estão os extratos(/<mes>)
      const pastaExtratosAgua = pastaAgua
        ? await encontrarSubpastaFlexivel(pastaAgua, ['aqui estao os extratos', 'extratos'])
        : null;
      const pastaExtratosAguaMes = pastaExtratosAgua
        ? (await encontrarSubpastaFlexivel(pastaExtratosAgua, candidatosMes)) || pastaExtratosAgua
        : null;
      const agua = await listarArquivos(pastaExtratosAguaMes, baseResolvido, ['.xlsx', '.xls', '.csv']);

      // 4. Nossos extratos de gás: <ano>/gás/<mes>
      const pastaGasMes = pastaGas
        ? await encontrarSubpastaFlexivel(pastaGas, candidatosMes)
        : null;
      const gasIndividual = await listarArquivos(pastaGasMes, baseResolvido, ['.xlsx', '.xls', '.csv']);

      return NextResponse.json({
        success: true,
        basePath: baseResolvido,
        pastasDetectadas: {
          comgas: pastaComgasMes,
          contaJusta: pastaContaJustaMes,
          agua: pastaExtratosAguaMes,
          gasIndividual: pastaGasMes
        },
        arquivos: {
          comgasPdfs,
          agua,
          gasIndividual,
          sergioAgua,
          sergioGas
        }
      });
    }

    if (action === 'ler') {
      const caminhoRelativo = String(body?.caminhoRelativo || '').trim();
      const arquivoAlvo = caminhoRelativo.startsWith('__PROJETO_FATURAS__:')
        ? resolverSeguro(
            path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'faturas'),
            caminhoRelativo.replace('__PROJETO_FATURAS__:', '')
          )
        : resolverSeguro(baseResolvido, caminhoRelativo);
      if (!arquivoAlvo) {
        return NextResponse.json({ error: 'Caminho de arquivo inválido.' }, { status: 403 });
      }

      const buffer = await fs.readFile(arquivoAlvo);
      const ext = path.extname(arquivoAlvo).toLowerCase();
      const mimeType =
        ext === '.pdf'
          ? 'application/pdf'
          : ext === '.csv'
            ? 'text/csv'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

      return NextResponse.json({
        success: true,
        nome: path.basename(arquivoAlvo),
        mimeType,
        base64: buffer.toString('base64')
      });
    }

    if (action === 'salvar') {
      const mes = String(body?.mes || 'Fechamento').replace(/[/\\:*?"<>|]/g, '_').trim();
      const nomeArquivoExcel = String(body?.nomeArquivoExcel || `AcquaPlay_Fechamento_${mes}.xlsx`)
        .replace(/[/\\:*?"<>|]/g, '_');
      const excelBase64 = String(body?.excelBase64 || '');
      const relatorioSergioTexto = String(body?.relatorioSergioTexto || '');

      const pastaSaida = resolverSeguro(
        baseResolvido,
        path.join('Acquaplay execução', 'fechamentos', mes)
      );
      if (!pastaSaida) {
        return NextResponse.json({ error: 'Pasta de saída inválida.' }, { status: 403 });
      }

      await fs.mkdir(pastaSaida, { recursive: true });
      const arquivosSalvos: string[] = [];

      if (excelBase64) {
        const caminhoExcel = path.join(pastaSaida, nomeArquivoExcel);
        await fs.writeFile(caminhoExcel, Buffer.from(excelBase64, 'base64'));
        arquivosSalvos.push(caminhoExcel);
      }

      if (relatorioSergioTexto) {
        const caminhoTxt = path.join(pastaSaida, `Relatorio_Sergio_${mes}.txt`);
        await fs.writeFile(caminhoTxt, relatorioSergioTexto, 'utf-8');
        arquivosSalvos.push(caminhoTxt);
      }

      return NextResponse.json({
        success: true,
        pastaSaida,
        arquivosSalvos
      });
    }

    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro interno no robô de pasta.' },
      { status: 500 }
    );
  }
}
