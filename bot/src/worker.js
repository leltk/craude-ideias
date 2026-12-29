// Bot do Discord: /ideas vira uma issue no GitHub.
// Segredos (só na Cloudflare): DISCORD_BOT_TOKEN e GITHUB_TOKEN.
// Opcional: SERVIDORES, ids de servidores do Discord separados por vírgula. Vazio aceita todos.

const REPOSITORIO = "leltk/craude-ideias";

const PROJETOS = {
  treino: { nome: "Treino de CS", rotulo: "treino" },
  clipe: { nome: "Clipes de CS", rotulo: "clipe" },
};

export const COMANDO = {
  name: "ideas",
  description: "Manda uma ideia para o treino ou para os clipes de CS",
  type: 1,
  contexts: [0], // só dentro de servidor
  integration_types: [0],
  options: [
    {
      type: 3,
      name: "projeto",
      description: "Para qual projeto é a ideia?",
      required: true,
      choices: Object.entries(PROJETOS).map(([value, p]) => ({ name: p.nome, value })),
    },
    {
      type: 3,
      name: "ideia",
      description: "Conte a ideia (fica pública no GitHub)",
      required: true,
      min_length: 5,
      max_length: 1500,
    },
  ],
};

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") {
      const { origin, pathname } = new URL(request.url);
      return pathname === "/ligar" ? ligar(origin, env) : new Response("Bot de ideias no ar.");
    }

    const corpo = await request.text();
    if (!(await assinaturaValida(request, corpo, env))) {
      return new Response("assinatura inválida", { status: 401 });
    }
    const interacao = JSON.parse(corpo);

    if (interacao.type === 1) return Response.json({ type: 1 }); // PING do Discord

    if (interacao.type !== 2 || interacao.data?.name !== COMANDO.name) {
      return avisar("Não conheço esse comando.");
    }
    if (!servidorPermitido(interacao.guild_id, env.SERVIDORES)) {
      return avisar("Este bot não está liberado neste servidor.");
    }

    // Responde já ("pensando...") e cria a issue em seguida, porque o Discord só espera 3 segundos.
    ctx.waitUntil(guardarIdeia(interacao, env));
    return Response.json({ type: 5 });
  },
};

function avisar(content) {
  return Response.json({ type: 4, data: { content, flags: 64 } });
}

function servidorPermitido(id, lista) {
  const ids = (lista ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return ids.length === 0 || ids.includes(id);
}

async function assinaturaValida(request, corpo, env) {
  try {
    const assinatura = deHex(request.headers.get("X-Signature-Ed25519"));
    const hora = request.headers.get("X-Signature-Timestamp");
    const chave = await crypto.subtle.importKey("raw", deHex(await chavePublica(env)), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", chave, assinatura, new TextEncoder().encode(hora + corpo));
  } catch {
    return false;
  }
}

function deHex(texto) {
  const limpo = texto.trim();
  if (!/^([0-9a-f]{2})+$/i.test(limpo)) throw new Error("hex inválido");
  return Uint8Array.from(limpo.match(/../g), (b) => parseInt(b, 16));
}

async function discord(env, metodo, caminho, corpo) {
  const r = await fetch(`https://discord.com/api/v10${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN?.trim()}`, "Content-Type": "application/json" },
    body: corpo && JSON.stringify(corpo),
  });
  if (!r.ok) throw new Error(`Discord respondeu ${r.status} em ${caminho}: ${await r.text()}`);
  return r.json();
}

// A chave não muda, então basta buscar uma vez enquanto o Worker estiver acordado.
let chaveGuardada;
async function chavePublica(env) {
  chaveGuardada ??= (await discord(env, "GET", "/applications/@me")).verify_key;
  return chaveGuardada;
}

// Registra o comando, aponta o Discord para este Worker e abre a tela de escolher o servidor.
// Repetir não muda nada, então pode ficar aberto.
async function ligar(origem, env) {
  try {
    const app = await discord(env, "GET", "/applications/@me");
    await discord(env, "PUT", `/applications/${app.id}/commands`, [COMANDO]);
    if (app.interactions_endpoint_url !== `${origem}/`) {
      await discord(env, "PATCH", "/applications/@me", { interactions_endpoint_url: `${origem}/` });
    }
    return Response.redirect(
      `https://discord.com/oauth2/authorize?client_id=${app.id}&scope=applications.commands`, 302);
  } catch (erro) {
    console.error("falha ao ligar", erro.message);
    return new Response("Não consegui ligar o bot. Confira o token do Discord.", { status: 502 });
  }
}

// A issue sai com a conta do dono do token: sem isto, um "@fulano" notificaria alguém no GitHub,
// e um comentário HTML esconderia texto de quem lê a página.
function neutralizar(texto) {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/@/g, "@\u200b");
}

export function montarIssue(projeto, ideia, autor) {
  const linha = ideia.replace(/\s+/g, " ").trim();
  const letras = [...linha];
  const titulo = letras.length > 70 ? letras.slice(0, 69).join("").trimEnd() + "…" : linha;
  const citada = neutralizar(ideia.trim()).split(/\r?\n/).map((l) => `> ${l}`).join("\n");
  return {
    title: titulo.replace(/@/g, "@\u200b"),
    body: `${citada}\n\nProjeto: ${projeto.nome}\nEnviada por ${neutralizar(autor)} no Discord, com \`/ideas\`.`,
    labels: [projeto.rotulo, "nova"],
  };
}

async function guardarIdeia(interacao, env) {
  const opcoes = Object.fromEntries((interacao.data.options ?? []).map((o) => [o.name, o.value]));
  const ideia = String(opcoes.ideia ?? "");
  const usuario = interacao.member?.user ?? interacao.user;
  let content;
  try {
    const projeto = PROJETOS[opcoes.projeto];
    if (!projeto) throw new Error("projeto desconhecido");
    const r = await fetch(`https://api.github.com/repos/${REPOSITORIO}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN?.trim()}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "bot-de-ideias",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(montarIssue(projeto, ideia, usuario?.global_name ?? usuario?.username ?? "alguém")),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`GitHub respondeu ${r.status}: ${await r.text()}`);
    const issue = await r.json();
    content = `💡 Ideia ${issue.number} guardada em **${projeto.nome}**: <${issue.html_url}>\n>>> ${ideia}`;
  } catch (erro) {
    console.error("falha ao guardar a ideia", erro.message);
    content = `⚠️ Não consegui guardar a ideia. Copie e tente de novo daqui a pouco:\n>>> ${ideia}`;
  }
  const r = await fetch(
    `https://discord.com/api/v10/webhooks/${interacao.application_id}/${interacao.token}/messages/@original`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
    },
  );
  if (!r.ok) console.error("falha ao responder no Discord", r.status, await r.text());
}
