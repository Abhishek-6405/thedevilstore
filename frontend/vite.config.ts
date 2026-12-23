import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

function publicApiOrigin(value: string | undefined): string {
  if (!value?.trim()) return ''
  const invalid = () => new Error('VITE_API_ORIGIN must be a public HTTPS origin without a path, credentials, query, or fragment.')
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw invalid()
  }
  const hostname = url.hostname.replace(/\.$/, '')
  const loopback = /^(?:localhost|.+\.localhost|127\..+|0\.0\.0\.0|\[::1\]|\[::\])$/.test(hostname)
  if (url.protocol !== 'https:' || loopback || url.pathname !== '/' || url.username || url.password || url.search || url.hash) {
    throw invalid()
  }
  return url.origin
}

export default defineConfig(({mode})=>{
  const local=loadEnv(mode,process.cwd(),'STORE_DEV_')
  const backend=local.STORE_DEV_API_ORIGIN??process.env.API_ORIGIN??'http://127.0.0.1:8000'
  const proxy=Object.fromEntries(['/api','/uploads','/sitemap.xml','/robots.txt'].map(path=>[path,{target:backend,changeOrigin:true}]))
  const apiOrigin=publicApiOrigin(loadEnv(mode,process.cwd(),'VITE_').VITE_API_ORIGIN)
  return {
    plugins:[react(),tailwind()],
    define:{'import.meta.env.VITE_API_ORIGIN':JSON.stringify(apiOrigin)},
    server:{strictPort:true,proxy},
    preview:{strictPort:true,proxy},
  }
})
