export const escaped = (text: string) =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function consentPage(
  client: string,
  redirectHost: string,
  local: boolean,
  handle: string,
): string {
  const warning = local
    ? "<p>It answers on this computer: any program here could be listening, whatever it calls itself.</p>"
    : "";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Allow an agent · NoVibe cockpit</title>
    <style>
      :root { color-scheme: light dark; --ink: #121212; --dim: #55555e; --ground: #fff6e5; --panel: #fff; --edge: #121212; --button: #6834d9 }
      @media (prefers-color-scheme: dark) { :root { --ink: #fff6e5; --dim: #b3ab9c; --ground: #121212; --panel: #1c1b19; --edge: #d9cfbb; --button: #9b74f8 } }
      body { margin: 0; padding: 48px 16px; color: var(--ink); font: 15px/1.6 system-ui, sans-serif; background: var(--ground) }
      main { max-width: 460px; margin: 0 auto; padding: 24px; background: var(--panel); border: 3px solid var(--edge); border-radius: 16px; box-shadow: 5px 5px 0 var(--edge) }
      h1 { margin: 0 0 12px; font-size: 20px }
      p { margin: 0 0 12px; color: var(--dim) }
      form { display: flex; gap: 10px; margin-top: 18px }
      button { padding: 8px 16px; font: inherit; font-weight: 600; border: 2px solid var(--edge); border-radius: 12px; cursor: pointer; color: var(--ink); background: var(--panel) }
      button[value="allow"] { color: #fff; background: var(--button) }
    </style>
  </head>
  <body>
    <main>
      <h1>Allow “${escaped(client)}” to plan for you?</h1>
      <p>It may read your roadmap, start epics and put features into them, in the repositories you gave the NoVibe app. You sign in with GitHub next.</p>
      <p>It receives its access at <strong>${escaped(redirectHost)}</strong>.</p>
      ${warning}
      <form method="post">
        <input type="hidden" name="handle" value="${escaped(handle)}" />
        <button type="submit" name="decision" value="allow">Allow</button>
        <button type="submit" name="decision" value="deny">Deny</button>
      </form>
    </main>
  </body>
</html>`;
}
