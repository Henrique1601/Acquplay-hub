import fs from 'node:fs';
import path from 'node:path';

const TARGET_URL = 'https://virtual.comgas.com.br/?login-documento-e-codigo-usuario=';
const MEMORY_PATH = path.resolve(process.cwd(), 'scripts', 'robo-comgas-memory.json');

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

const DEFAULT_CLOSE_SELECTORS = [
  "button[aria-label='Close']",
  "button[aria-label='Fechar']",
  'button.close',
  'button.btn-close',
  "button:has-text('×')",
  "button:has-text('X')",
  "span:has-text('×')",
  '.modal-header button',
  '.modal-header svg',
  '.modal-content svg.cursor-pointer'
];

function carregarMemoria() {
  if (fs.existsSync(MEMORY_PATH)) {
    try {
      const data = JSON.parse(fs.readFileSync(MEMORY_PATH, 'utf-8'));
      return {
        closeSelectors: Array.isArray(data.closeSelectors) ? data.closeSelectors : [...DEFAULT_CLOSE_SELECTORS],
        learnedSelectors: Array.isArray(data.learnedSelectors) ? data.learnedSelectors : [],
        knownPopups: data.knownPopups || {}
      };
    } catch {
      // ignora arquivo corrompido
    }
  }
  return {
    closeSelectors: [...DEFAULT_CLOSE_SELECTORS],
    learnedSelectors: [],
    knownPopups: {}
  };
}

function salvarMemoria(memoria) {
  fs.writeFileSync(MEMORY_PATH, JSON.stringify(memoria, null, 2), 'utf-8');
}

function promoverSeletor(memoria, seletor, titulo = '') {
  if (!seletor) return;
  memoria.closeSelectors = [
    seletor,
    ...memoria.closeSelectors.filter(s => s !== seletor)
  ];
  if (titulo) {
    const chave = titulo.slice(0, 80);
    const atual = memoria.knownPopups[chave] || { vezes: 0 };
    memoria.knownPopups[chave] = {
      vezes: atual.vezes + 1,
      melhorSeletor: seletor,
      ultimaVez: new Date().toISOString()
    };
  }
  salvarMemoria(memoria);
}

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

async function instalarObservadorDeCliques(page, memoria) {
  await page.exposeFunction('__roboRegistrarClique', info => {
    if (!info?.seletor) return;
    const jaExiste = memoria.learnedSelectors.includes(info.seletor);
    if (!jaExiste) {
      memoria.learnedSelectors.unshift(info.seletor);
    }
    promoverSeletor(memoria, info.seletor, info.contexto || 'clique_manual');
    console.log(`🧠 Aprendido com seu clique: "${info.seletor}"`);
  }).catch(() => {});

  await page.addInitScript(() => {
    window.addEventListener('click', ev => {
      if (!ev.isTrusted) return; // só aprende cliques reais do usuário
      const el = ev.target instanceof Element ? ev.target : null;
      if (!el) return;

      const clicavel = el.closest('button, a, [role="button"], svg, span, i') || el;
      let seletor = '';
      if (clicavel.id) {
        seletor = `#${clicavel.id}`;
      } else if (clicavel.getAttribute('aria-label')) {
        seletor = `${clicavel.tagName.toLowerCase()}[aria-label="${clicavel.getAttribute('aria-label')}"]`;
      } else if (typeof clicavel.className === 'string' && clicavel.className.trim()) {
        const classes = clicavel.className.trim().split(/\s+/).slice(0, 2).join('.');
        seletor = `${clicavel.tagName.toLowerCase()}.${classes}`;
      } else {
        seletor = clicavel.tagName.toLowerCase();
      }

      const modal = clicavel.closest('modal-container, .modal, [role="dialog"]');
      const contexto = modal ? (modal.textContent || '').trim().slice(0, 60) : 'pagina';
      if (typeof window.__roboRegistrarClique === 'function') {
        window.__roboRegistrarClique({ seletor, contexto });
      }
    }, true);
  });
}

async function tratarPopupsEModais(page, memoria) {
  for (let rodada = 0; rodada < 3; rodada++) {
    await page.waitForTimeout(500);
    const modal = page.locator('modal-container, .modal.show, [role="dialog"]').first();
    if (!(await modal.isVisible().catch(() => false))) return;

    // Nunca fechar o próprio modal de login caso ainda esteja na tela (ex: aguardando reCAPTCHA)
    if (await modal.locator('input#cpfCnpj, #btnEnviar').count()) return;

    const titulo = ((await modal.innerText().catch(() => '')) || '').trim().split('\n')[0] || '';

    // 1. Tenta seletores aprendidos e padrões
    for (const seletor of memoria.closeSelectors) {
      const btn = modal.locator(seletor).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click().catch(() => {});
        await page.waitForTimeout(600);
        if (!(await modal.isVisible().catch(() => false))) {
          promoverSeletor(memoria, seletor, titulo);
          return;
        }
      }
    }

    // 2. Heurística canto superior direito (ex: X azul de "Atualize seus dados de Contato")
    const clicouTopoDireito = await page.evaluate(() => {
      const m = document.querySelector('modal-container, .modal.show, [role="dialog"]');
      if (!m) return false;
      const rect = m.getBoundingClientRect();
      const candidatos = Array.from(m.querySelectorAll('button, a, svg, i, span'));
      for (const el of candidatos) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.width <= 60 && r.height > 0 && r.height <= 60) {
          const noTopoDireito = r.top < rect.top + 120 && r.right > rect.left + rect.width * 0.6;
          const txt = (el.textContent || '').trim().toLowerCase();
          if (noTopoDireito || txt === 'x' || txt === '×') {
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            if (typeof el.click === 'function') el.click();
            return true;
          }
        }
      }
      return false;
    });

    if (clicouTopoDireito) {
      await page.waitForTimeout(700);
      if (!(await modal.isVisible().catch(() => false))) {
        promoverSeletor(memoria, 'heuristica_topo_direito', titulo);
        console.log(`✅ Popup "${titulo.slice(0, 40)}" fechado no X superior direito.`);
        return;
      }
    }

    // 3. Fallback: remove overlay residual do DOM
    await page.evaluate(() => {
      document.querySelectorAll('modal-container, .modal-backdrop, .modal').forEach(m => m.remove());
      document.body.classList.remove('modal-open');
      document.body.style.overflow = 'auto';
    });
    await page.waitForTimeout(300);
  }
}

async function baixarFaturaMedidor(context, cnpj, medidor, arquivoSaida, memoria) {
  const page = await context.newPage();
  await page.addInitScript("Object.defineProperty(navigator, 'webdriver', {get: () => undefined});");
  await instalarObservadorDeCliques(page, memoria);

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

    // Aguarda sair do modal de login (até 15s) antes de tratar popups pós-login
    await page.waitForFunction(
      () => !document.querySelector('modal-container input#cpfCnpj'),
      { timeout: 15000 }
    ).catch(() => {});

    await page.waitForTimeout(2500);
    await tratarPopupsEModais(page, memoria);

    // Se ainda estiver deslogado (ex: reCAPTCHA na tela), aguarda usuário ou falha rápido
    if (await page.locator('modal-container input#cpfCnpj').count()) {
      throw new Error('Login não concluído (possível reCAPTCHA ou dados inválidos).');
    }

    // Navega até Extrato 2ª Via
    const clicouExtrato = await page.evaluate(() => {
      const elements = Array.from(document.querySelectorAll('p, a, span, div, button'));
      const target = elements.find(el => {
        const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
        return txt === 'Extrato 2ª Via' || txt.includes('Extrato 2ª Via');
      });
      if (target) {
        target.click();
        if (target.parentElement) target.parentElement.click();
        return true;
      }
      return false;
    });
    console.log(`   [${medidor.bloco}] Clique em "Extrato 2ª Via": ${clicouExtrato ? 'OK' : 'NÃO ENCONTRADO'}`);

    await page.waitForTimeout(4000);
    await tratarPopupsEModais(page, memoria);

    // Baixa PDF da 2ª Via
    console.log(`   [${medidor.bloco}] Aguardando botão "PDF da 2ª Via"...`);
    const btnPdf = page.locator("button:has-text('PDF da 2ª Via')").first();
    await btnPdf.waitFor({ state: 'visible', timeout: 20000 });

    console.log(`   [${medidor.bloco}] Clicando em "PDF da 2ª Via"...`);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 25000 }),
      btnPdf.click()
    ]);
    await download.saveAs(arquivoSaida);
    if (!fs.existsSync(arquivoSaida) || fs.statSync(arquivoSaida).size === 0) {
      throw new Error('Arquivo PDF salvo está vazio.');
    }
  } catch (err) {
    await page.screenshot({ path: path.join(path.dirname(arquivoSaida), `erro_${medidor.codigo}.png`), timeout: 5000 }).catch(() => {});
    throw err;
  } finally {
    await page.close().catch(() => {});
  }
}

async function main() {
  carregarEnvLocal();
  const memoria = carregarMemoria();

  const cnpj = (lerArg('cnpj', process.env.ACQUAPLAY_CNPJ || '')).replace(/\D/g, '');
  const mes = lerArg('mes', 'Outubro');
  const only = lerArg('only', '');
  const forcar = process.argv.includes('--force');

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

  const pastaDestino = path.resolve(process.cwd(), 'faturas', mes);
  fs.mkdirSync(pastaDestino, { recursive: true });
  console.log(`📁 Pasta de destino: ${pastaDestino}`);
  console.log(`🧠 Memória ativa: ${memoria.closeSelectors.length} seletores carregados (${MEMORY_PATH})`);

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

  const listaMedidores = only
    ? MEDIDORES_COMGAS.filter(m => m.codigo === only)
    : MEDIDORES_COMGAS;

  try {
    for (const medidor of listaMedidores) {
      const arquivoSaida = path.join(pastaDestino, `${medidor.codigo}_${medidor.bloco}.pdf`);
      if (!forcar && fs.existsSync(arquivoSaida)) {
        console.log(`⏭️  Já existe: ${medidor.codigo} (${medidor.bloco})`);
        continue;
      }

      console.log(`🔎 Baixando ${medidor.bloco} (Código: ${medidor.codigo})...`);
      let baixado = false;
      for (let tentativa = 1; tentativa <= 3 && !baixado; tentativa++) {
        const context = await browser.newContext({
          viewport: null,
          acceptDownloads: true,
          userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        });
        try {
          await baixarFaturaMedidor(context, cnpj, medidor, arquivoSaida, memoria);
          console.log(`✅ Salvo: ${path.basename(arquivoSaida)}`);
          baixado = true;
        } catch (err) {
          console.log(`⚠️  Tentativa ${tentativa}/3 falhou para ${medidor.codigo}: ${err.message}`);
        } finally {
          await context.close();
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
