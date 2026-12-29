# Ideias

Ideias dos amigos para o treino de CS e para os clipes de CS. No Discord, `/ideas` cria uma issue aqui.

| Rótulo | Para quê |
| --- | --- |
| `treino` | ideia do treino de CS |
| `clipe` | ideia dos clipes de CS |
| `nova` | acabou de chegar |
| `aguardando` | já foi reescrita, falta o dono do projeto decidir |
| `aprovada` | o dono disse sim |
| `recusada` | o dono disse não |

Este repositório é público: qualquer pessoa lê as ideias e o nome de quem mandou.

## Pedir as ideias ao Claude

- Treino: "Leia o CLAUDE.md de leltk/craude-ideias e me traga as ideias novas de treino."
- Clipes: "Leia o CLAUDE.md de leltk/craude-ideias e me traga as ideias novas de clipe."

Para o Claude trocar os rótulos, a conta do GitHub dele precisa ser colaboradora deste repositório.

## O bot

Fica em `bot/` e roda em um Cloudflare Worker chamado `ideias`. Testes: `cd bot && npm test`.
Os segredos `DISCORD_BOT_TOKEN` e `GITHUB_TOKEN` ficam só na Cloudflare. Abrir `/ligar` no endereço do Worker
registra o comando, liga o Discord ao Worker e abre a tela de escolher o servidor.
