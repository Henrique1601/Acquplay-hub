import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const MEDIDORES_COMGAS = [
  { codigo: '30267218', bloco: 'BLOCO_A_MEDIDOR_1' },
  { codigo: '30461499', bloco: 'BLOCO_A_MEDIDOR_2' },
  { codigo: '30446422', bloco: 'BLOCO_B_MEDIDOR_1' },
  { codigo: '30461286', bloco: 'BLOCO_B_MEDIDOR_2' },
  { codigo: '30446732', bloco: 'BLOCO_C_MEDIDOR_1' },
  { codigo: '30461669', bloco: 'BLOCO_C_MEDIDOR_2' },
  { codigo: '30449170', bloco: 'BLOCO_D_MEDIDOR_1' },
  { codigo: '30461863', bloco: 'BLOCO_D_MEDIDOR_2' },
  { codigo: '30461413', bloco: 'BLOCO_E_MEDIDOR_1' },
  { codigo: '30446945', bloco: 'BLOCO_E_MEDIDOR_2' },
  { codigo: '30449197', bloco: 'BLOCO_F_MEDIDOR_1' },
  { codigo: '30461430', bloco: 'BLOCO_F_MEDIDOR_2' },
  { codigo: '30449219', bloco: 'BLOCO_G_MEDIDOR_1' },
  { codigo: '30461456', bloco: 'BLOCO_G_MEDIDOR_2' },
  { codigo: '30462266', bloco: 'BLOCO_H_MEDIDOR_1' },
  { codigo: '30466377', bloco: 'BLOCO_H_MEDIDOR_2' }
];

function carregarEnvLocal() {
  for (const nome of ['.env.local', '.env']) {
    const caminho = path.resolve(process.cwd(), nome);
    if (!fs.existsSync(caminho)) continue;
    const linhas = fs.readFileSync(caminho, 'utf-8').split(/\r?\n/);
    for (const linha of linhas) {
      const limpa = linha.trim();
      if (!limpa || limpa.startsWith('#')) continue;
      const idx = limpa.indexOf('=');
      if (idx === -1) continue;
      const chave = limpa.slice(0, idx).trim();
      const valor = limpa.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[chave]) process.env[chave] = valor;
    }
  }
}

function lerArg(nome, padrao) {
  const prefixo = `--${nome}=`;
  const encontrado = process.argv.find(a => a.startsWith(prefixo));
  return encontrado ? encontrado.slice(prefixo.length) : padrao;
}

function perguntarEnter(mensagem) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(mensagem, () => {
      rl.close();
      resolve();
    });
  });
}

async function main() {
  carregarEnvLocal();

  const baseDir = lerArg('base', process.env.ACQUAPLAY_BASE_DIR || '');
  const cnpj = (lerArg('cnpj', process.env.ACQUAPLAY_CNPJ || '')).replace(/\D/g, '');
  const ano = lerArg('ano', String(new Date().getFullYear()));
  const mes = lerArg('mes', 'Outubro');
  const forcar = process.argv.includes('--force');

  if (!baseDir) {
    console.error('❌ ACQUAPLAY_BASE_DIR não configurado. Crie um .env.local baseado no .env.example.');
    process.exit(1);
  }
  if (!cnpj || /^0+$/.test(cnpj)) {
    console.error('❌ ACQUAPLAY_CNPJ não configurado no .env.local.');
    process.exit(1);
  }

  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('❌ Playwright não encontrado. Instale uma vez com:\n   npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }

  const pastaDestino = path.join(baseDir, ano, 'gás', 'contas Comgás', mes);
  fs.mkdirSync(pastaDestino, { recursive: true });
  console.log(`📁 Pasta de destino: ${pastaDestino}`);

  let browser;
  try {
    browser = await chromium.launch({ headless: false });
  } catch {
    // Fallback para Chrome ou Edge já instalados no Windows caso o Chromium do Playwright não esteja baixado
    try {
      browser = await chromium.launch({ headless: false, channel: 'chrome' });
    } catch {
      browser = await chromium.launch({ headless: false, channel: 'msedge' });
    }
  }
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();

  try {
    for (const medidor of MEDIDORES_COMGAS) {
      const arquivoSaida = path.join(pastaDestino, `${medidor.codigo}_${medidor.bloco}.pdf`);
      if (!forcar && fs.existsSync(arquivoSaida)) {
        console.log(`⏭️  Já existe: ${medidor.codigo} (${medidor.bloco})`);
        continue;
      }

      console.log(`\n🔎 Acessando Comgás para ${medidor.bloco} (Código: ${medidor.codigo})...`);
      await page.goto('https://virtual.comgas.com.br/?login-documento-e-codigo-usuario=', {
        waitUntil: 'networkidle',
        timeout: 30000
      }).catch(() => {});

      // Aguarda a SPA renderizar os campos de input na tela
      await page.waitForSelector('input:not([type="hidden"])', { timeout: 15000 }).catch(() => {});

      // Tenta localizar por atributos comuns; se não achar, usa os 2 primeiros inputs visíveis
      let campoCnpj = page.locator('input[name*="cpf" i], input[name*="cnpj" i], input[name*="doc" i], input[placeholder*="CNPJ" i], input[placeholder*="CPF" i], input[formcontrolname*="doc" i]').first();
      let campoCodigo = page.locator('input[name*="codigo" i], input[name*="usuario" i], input[placeholder*="Código" i], input[formcontrolname*="codigo" i]').first();

      if (!(await campoCnpj.count())) {
        campoCnpj = page.locator('input:not([type="hidden"]):visible').nth(0);
      }
      if (!(await campoCodigo.count())) {
        campoCodigo = page.locator('input:not([type="hidden"]):visible').nth(1);
      }

      let preenchido = false;
      if (await campoCnpj.count()) {
        await campoCnpj.click().catch(() => {});
        await campoCnpj.fill(cnpj).catch(() => {});
        preenchido = true;
      }
      if (await campoCodigo.count()) {
        await campoCodigo.click().catch(() => {});
        await campoCodigo.fill(medidor.codigo).catch(() => {});
        preenchido = true;
      }

      if (preenchido) {
        console.log(`✅ CNPJ e código ${medidor.codigo} preenchidos na tela.`);
      } else {
        console.log(`⚠️  Não encontrei os campos automaticamente. Preencha na janela do navegador: CNPJ ${cnpj} | Código ${medidor.codigo}`);
      }

      // Captura qualquer download que você disparar no navegador durante esta etapa
      let baixadoNestaEtapa = false;
      const onDownload = async download => {
        try {
          await download.saveAs(arquivoSaida);
          baixadoNestaEtapa = true;
          console.log(`✅ PDF salvo automaticamente: ${path.basename(arquivoSaida)}`);
        } catch (err) {
          console.log(`⚠️  Erro ao salvar download: ${err.message}`);
        }
      };
      page.on('download', onDownload);

      console.log('👉 No navegador: resolva o CAPTCHA (se aparecer), clique em Entrar e baixe a fatura PDF.');
      await perguntarEnter('   Quando o PDF terminar de baixar (ou para pular), pressione ENTER aqui... ');

      if (!baixadoNestaEtapa) {
        const btnPdf = page.locator('a:has-text("PDF"), button:has-text("PDF"), a:has-text("2ª via"), button:has-text("Baixar")').first();
        if (await btnPdf.count()) {
          const downloadPromise = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
          await btnPdf.click().catch(() => {});
          const dl = await downloadPromise;
          if (dl) {
            await dl.saveAs(arquivoSaida).catch(() => {});
            baixadoNestaEtapa = true;
            console.log(`✅ PDF salvo: ${path.basename(arquivoSaida)}`);
          }
        }
      }

      page.off('download', onDownload);
      if (!baixadoNestaEtapa) {
        console.log(`⚠️  Nenhum download capturado para ${medidor.codigo}. Seguindo para o próximo.`);
      }
    }
  } finally {
    await browser.close();
  }

  console.log('\n🏁 Robô Comgás finalizado! Agora clique em "Importar da Pasta" no AcquaPlay Hub.');
}

main().catch(err => {
  console.error('❌ Erro no Robô Comgás:', err);
  process.exit(1);
});
