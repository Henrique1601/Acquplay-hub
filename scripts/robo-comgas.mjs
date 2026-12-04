import fs from 'node:fs';
import path from 'node:path';

const TARGET_URL = 'https://virtual.comgas.com.br/?login-documento-e-codigo-usuario=';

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

const CLOSE_SELECTORS = [
  "button[aria-label='Close']",
  "button[aria-label='Fechar']",
  'button.close',
  'button.btn-close',
  "button:has-text('×')",
  "button:has-text('X')",
  '.modal-header button',
  '.modal-header svg'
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

async function tratarPopupsEModais(page) {
  const modal = page.locator('modal-container, .modal.show, [role="dialog"]').first();
  if (!(await modal.isVisible().catch(() => false))) return;

  for (const seletor of CLOSE_SELECTORS) {
    const btn = modal.locator(seletor).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click().catch(() => {});
      await page.waitForTimeout(600);
      if (!(await modal.isVisible().catch(() => false))) return;
    }
  }

  await page.evaluate(() => {
    document.querySelectorAll('modal-container, .modal-backdrop, .modal').forEach(m => m.remove());
    document.body.classList.remove('modal-open');
    document.body.style.overflow = 'auto';
  });
  await page.waitForTimeout(300);
}

async function baixarFaturaMedidor(context, cnpj, medidor, arquivoSaida) {
  const page = await context.newPage();
  await page.addInitScript("Object.defineProperty(navigator, 'webdriver', {get: () => undefined});");

  try {
    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(2000);

    // Aceita banner de cookies se aparecer
    const btnCookies = page.locator('button:has-text("Aceitar Todos")').first();
    if (await btnCookies.isVisible().catch(() => false)) {
      await btnCookies.click().catch(() => {});
      await page.waitForTimeout(400);
    }

    // Modal de login oficial da Comgás
    const modal = page.locator('modal-container').first();
    await modal.waitFor({ state: 'visible', timeout: 20000 });

    const cnpjInput = modal.locator('input#cpfCnpj');
    const codigoInput = modal.locator('input#codigoUsuario');
    const btnEnviar = modal.locator('#btnEnviar');

    await cnpjInput.click();
    await cnpjInput.pressSequentially(cnpj, { delay: 20 });
    await cnpjInput.press('Tab');

    await codigoInput.click();
    await codigoInput.pressSequentially(medidor.codigo, { delay: 20 });
    await codigoInput.press('Tab');

    await page.waitForTimeout(400);
    await btnEnviar.click();

    await page.waitForTimeout(4500);
    await tratarPopupsEModais(page);

    // Navega até Extrato 2ª Via
    await page.evaluate(() => {
      const elements = Array.from(document.querySelectorAll('p, a, span, div, button'));
      const target = elements.find(el => el.innerText && el.innerText.trim() === 'Extrato 2ª Via');
      if (target) {
        target.click();
        if (target.parentElement) target.parentElement.click();
      }
    });

    await page.waitForTimeout(4000);
    await tratarPopupsEModais(page);

    // Baixa PDF da 2ª Via
    const btnPdf = page.locator("button:has-text('PDF da 2ª Via')").first();
    await btnPdf.waitFor({ state: 'visible', timeout: 20000 });

    const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
    await btnPdf.click();
    const download = await downloadPromise;
    await download.saveAs(arquivoSaida);
  } finally {
    await page.close();
  }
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
    console.error('❌ Playwright não encontrado. Instale com:\n   npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }

  const pastaDestino = path.join(baseDir, ano, 'gás', 'contas Comgás', mes);
  fs.mkdirSync(pastaDestino, { recursive: true });
  console.log(`📁 Pasta de destino: ${pastaDestino}`);

  let browser;
  try {
    browser = await chromium.launch({ headless: false });
  } catch {
    try {
      browser = await chromium.launch({ headless: false, channel: 'chrome' });
    } catch {
      browser = await chromium.launch({ headless: false, channel: 'msedge' });
    }
  }

  const context = await browser.newContext({ acceptDownloads: true });

  try {
    for (const medidor of MEDIDORES_COMGAS) {
      const arquivoSaida = path.join(pastaDestino, `${medidor.codigo}_${medidor.bloco}.pdf`);
      if (!forcar && fs.existsSync(arquivoSaida)) {
        console.log(`⏭️  Já existe: ${medidor.codigo} (${medidor.bloco})`);
        continue;
      }

      console.log(`🔎 Baixando ${medidor.bloco} (Código: ${medidor.codigo})...`);
      let baixado = false;
      for (let tentativa = 1; tentativa <= 3 && !baixado; tentativa++) {
        try {
          await baixarFaturaMedidor(context, cnpj, medidor, arquivoSaida);
          console.log(`✅ Salvo: ${path.basename(arquivoSaida)}`);
          baixado = true;
        } catch (err) {
          console.log(`⚠️  Tentativa ${tentativa}/3 falhou para ${medidor.codigo}: ${err.message}`);
        }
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
