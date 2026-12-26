import { fileURLToPath } from 'node:url'

// Build the fixed entry in memory. No listening port, Vite app plugins, .env,
// public directory, filesystem server, or editor shell in the browser.
export async function previewAssets() {
  const { build } = await import('vite')
  const root = fileURLToPath(new URL('../', import.meta.url))
  const result = await build({
    // Vite's default production mode mutates NODE_ENV in the MCP host.
    root, mode: 'preview', configFile: false, envFile: false, publicDir: false, logLevel: 'silent',
    resolve: { alias: { '@': root + 'src' } },
    build: {
      write: false, target: 'esnext', minify: false, reportCompressedSize: false,
      rollupOptions: { input: root + 'mcp/preview.html' },
    },
  })
  if (!('output' in result)) throw new Error('Missing preview bundle.')
  const assets = new Map<string, { body: string | Buffer, contentType: string }>()
  for (const file of result.output) {
    const data = file.type === 'asset' ? file.source : file.code
    assets.set('/' + file.fileName, {
      body: typeof data === 'string' ? data : Buffer.from(data),
      contentType: file.fileName.endsWith('.html') ? 'text/html' : 'text/javascript',
    })
  }
  return assets
}
