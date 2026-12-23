import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig(({mode})=>{
  const local=loadEnv(mode,process.cwd(),'STORE_DEV_')
  const backend=local.STORE_DEV_API_ORIGIN??process.env.API_ORIGIN??'http://127.0.0.1:8000'
  const proxy=Object.fromEntries(['/api','/uploads','/sitemap.xml','/robots.txt'].map(path=>[path,{target:backend,changeOrigin:true}]))
  return {plugins:[react(),tailwind()],server:{strictPort:true,proxy},preview:{strictPort:true,proxy}}
})
