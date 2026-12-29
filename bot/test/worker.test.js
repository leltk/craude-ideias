import test from "node:test";
import assert from "node:assert/strict";
import worker, { montarIssue } from "../src/worker.js";

const par = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
const hex = (b) => Buffer.from(b).toString("hex");
const chave = hex(await crypto.subtle.exportKey("raw", par.publicKey));
const env = {
  DISCORD_BOT_TOKEN: "bot",
  GITHUB_TOKEN: "gh",
};

async function chamar(interacao, { estragar = false, ambiente = env, github = 201 } = {}) {
  const corpo = JSON.stringify(interacao);
  const hora = "1700000000";
  const s = await crypto.subtle.sign("Ed25519", par.privateKey, new TextEncoder().encode(hora + corpo));
  const pedidos = [];
  const espera = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    pedidos.push({ url: String(url), metodo: o.method, auth: o.headers.Authorization, corpo: o.body && JSON.parse(o.body) });
    if (String(url).endsWith("/applications/@me")) return Response.json({ id: "app", verify_key: chave });
    return String(url).includes("api.github.com")
      ? Response.json({ number: 7, html_url: "https://github.com/x/y/issues/7" }, { status: github })
      : Response.json({});
  };
  try {
    const r = await worker.fetch(
      new Request("https://bot.test/", {
        method: "POST",
        headers: { "X-Signature-Ed25519": hex(s), "X-Signature-Timestamp": hora },
        body: estragar ? corpo + " " : corpo,
      }),
      ambiente,
      { waitUntil: (p) => espera.push(p) },
    );
    await Promise.all(espera);
    return { status: r.status, json: r.status === 200 ? await r.json() : null, pedidos: pedidos.filter((p) => !p.url.endsWith("/applications/@me")) };
  } finally {
    globalThis.fetch = original;
  }
}

const ideia = (texto, projeto = "treino") => ({
  type: 2, application_id: "app", token: "tok", guild_id: "g1",
  member: { user: { username: "ze", global_name: "Zé" } },
  data: { name: "ideas", options: [{ name: "projeto", value: projeto }, { name: "ideia", value: texto }] },
});

test("recusa assinatura errada e aceita o PING certo", async () => {
  assert.equal((await chamar({ type: 1 }, { estragar: true })).status, 401);
  assert.deepEqual((await chamar({ type: 1 })).json, { type: 1 });
});

test("/ligar registra o comando, salva o endereço e abre a instalação", async () => {
  const pedidos = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    pedidos.push([o.method, String(url).split("/v10")[1], o.body && JSON.parse(o.body)]);
    return Response.json({ id: "app", verify_key: chave });
  };
  try {
    const r = await worker.fetch(new Request("https://bot.test/ligar"), env, {});
    assert.equal(r.status, 302);
    assert.match(r.headers.get("Location"), /client_id=app&scope=applications.commands/);
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(pedidos.map((p) => p.slice(0, 2)), [
    ["GET", "/applications/@me"], ["PUT", "/applications/app/commands"], ["PATCH", "/applications/@me"]]);
  assert.equal(pedidos[2][2].interactions_endpoint_url, "https://bot.test/");
});

test("cria a issue com o rótulo do projeto e responde com o link", async () => {
  const r = await chamar(ideia("smoke na janela", "clipe"));
  assert.deepEqual(r.json, { type: 5 });
  assert.equal(r.pedidos[0].url, "https://api.github.com/repos/leltk/craude-ideias/issues");
  assert.deepEqual(r.pedidos[0].corpo.labels, ["clipe", "nova"]);
  assert.match(r.pedidos[1].corpo.content, /issues\/7/);
  assert.deepEqual(r.pedidos[1].corpo.allowed_mentions, { parse: [] });
});

test("se o GitHub falhar, avisa e devolve o texto", async () => {
  const r = await chamar(ideia("smoke na janela"), { github: 401 });
  assert.match(r.pedidos[1].corpo.content, /Não consegui[\s\S]*smoke na janela/);
});

test("servidor fora da lista não cria nada", async () => {
  const r = await chamar(ideia("oi oi oi"), { ambiente: { ...env, SERVIDORES: "g2, g3" } });
  assert.equal(r.json.type, 4);
  assert.equal(r.pedidos.length, 0);
});

test("não menciona ninguém, não esconde texto e corta o título", () => {
  const i = montarIssue({ nome: "T", rotulo: "treino" }, "oi @leltk <!-- escondido -->\nlinha 2 " + "a".repeat(100), "@ze");
  assert.doesNotMatch(i.body + i.title, /@[a-z]/);
  assert.doesNotMatch(i.body, /<!--/);
  assert.match(i.body, /\n> linha 2/);
  assert.equal([...i.title.replaceAll("\u200b", "")].length, 70);
});
