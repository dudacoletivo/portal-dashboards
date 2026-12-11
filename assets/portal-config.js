// Configuração central do portal — um item por cliente.
// Para trocar a senha de um cliente, gere um novo hash em admin/gerar-senha.html
// e substitua o valor de "passwordHash" abaixo.
const PORTAL_CLIENTS = [
  {
    slug: 'pato-com-laranja',
    name: 'Pato com Laranja',
    file: 'clientes/pato-com-laranja.html',
    color: '#F89E26',
    logo: 'assets/logos/pato-com-laranja.jpg',
    passwordHash: '6724ce288d8f10ae1dae28997d7778437a94ad62c16872ec084bd9683b9d7924'
  },
  {
    slug: 'spesso',
    name: 'Spesso',
    file: 'clientes/spesso.html',
    color: '#00498e',
    logo: 'assets/logos/spesso.png',
    passwordHash: '650e511a40711779f68667cce0dc1bcf82ea36c0bc17b29d34420dbd757f6857'
  },
  {
    slug: 'sunomono',
    name: 'Sunomono',
    file: 'clientes/sunomono.html',
    color: '#c32525',
    logo: 'assets/logos/sunomono.png',
    passwordHash: '98f48599263b706b4410d29cc05fc9ddb26a4c9ff49a43584a5f1bab6896bf8b'
  },
  {
    slug: 'cumbuca',
    name: 'Cumbuca',
    file: 'clientes/cumbuca.html',
    color: '#5e1255',
    logo: 'assets/logos/cumbuca.png',
    passwordHash: 'ee8e0058c81d80504f417a0223a3b3fd2b03397e21306e490919d27d470c533e'
  },
  {
    slug: 'garami-kimura-ipoke',
    name: 'Garami, Kimura & Ipoke',
    file: 'clientes/garami-kimura-ipoke.html',
    color: '#221F1D',
    logo: 'assets/logos/kimura.jpg',
    passwordHash: '0507a6306c35c2aeaa12bbfa69be2d95306367e1b4c62c0fa6d7003449c70356'
  },
  {
    slug: 'tapi',
    name: 'Tapí Tapioca',
    file: 'clientes/tapi.html',
    color: '#7B131F',
    logo: 'assets/logos/tapi.png',
    passwordHash: '5bac5240c27d3b36ca03b18f6876ec72b6d9dc128bf41a8e371c1217d00db9fe'
  },
  {
    slug: 'delli',
    name: 'Delli Jardim',
    file: 'clientes/delli.html',
    color: '#C1503F',
    logo: 'assets/logos/delli.png',
    passwordHash: '11ce08b0afaaf3967c3fe3e7563f9cb50856d9002f0178684ea5d4b9238d680b'
  },
  {
    slug: 'bubbeleh',
    name: 'Bubbeleh',
    file: 'clientes/bubbeleh.html',
    color: '#C2410C',
    logo: 'assets/logos/bubbeleh.png',
    passwordHash: '5c14c7b5c237d175addce10c03591fdf2b6e9d0edf1d47b8e2f1f9ad30f60057'
  },
  {
    slug: 'manekineko',
    name: 'Manekineko',
    file: 'clientes/manekineko.html',
    color: '#093F49',
    logo: 'assets/logos/manekineko.png',
    passwordHash: 'e6143245ca1f9db2b0111b0aebb034a90ea43da6efbe670c9b5b4d0f55e6b48e'
  },
  {
    // TODO: trocar passwordHash pela senha real assim que a Maria Eduarda passar.
    slug: 'pura',
    name: 'Pura Pizza & Pura Burguer',
    file: 'clientes/pura.html',
    color: '#1F5C3C',
    logo: 'assets/logos/pura.png',
    passwordHash: '8b71a008bb3aa4f429e5fa9b1274d02cf6824d50952fb0e19be80b091bab2283'
  }
];

// Senha de admin — dá acesso ao painel em admin/painel.html, que lista todos os clientes
// ativos acima e entra em qualquer dashboard sem pedir a senha individual de cada um.
// Para trocar, gere um novo hash em admin/gerar-senha.html e substitua o valor abaixo.
const ADMIN_PASSWORD_HASH = '2a72293915eb10146b8ebc474eadf388d7d28bbd13e3661450ffbfae410f22b5';

// Sessão fica válida por 12 horas neste navegador.
const PORTAL_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

async function portalSha256Hex(text) {
  const enc = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function portalGetSession() {
  try {
    const raw = localStorage.getItem('portal_session');
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || !session.client || !session.ts) return null;
    if (Date.now() - session.ts > PORTAL_SESSION_TTL_MS) return null;
    return session;
  } catch (e) {
    return null;
  }
}

function portalSetSession(slug) {
  localStorage.setItem('portal_session', JSON.stringify({ client: slug, ts: Date.now() }));
}

function portalLogout() {
  localStorage.removeItem('portal_session');
}

function portalGetAdminSession() {
  try {
    const raw = localStorage.getItem('portal_admin_session');
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || !session.admin || !session.ts) return null;
    if (Date.now() - session.ts > PORTAL_SESSION_TTL_MS) return null;
    return session;
  } catch (e) {
    return null;
  }
}

function portalSetAdminSession() {
  localStorage.setItem('portal_admin_session', JSON.stringify({ admin: true, ts: Date.now() }));
}

function portalAdminLogout() {
  localStorage.removeItem('portal_admin_session');
}
