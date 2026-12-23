import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, errorText, useShop } from './data'
import { Loading, StatusMessage } from './ui'

export function useAdmin<T>(path:string,enabled=true){return useQuery({queryKey:['admin',path],queryFn:()=>api<T>('/admin'+path),enabled,retry:false})}
export function useWrite(){
  const cache=useQueryClient()
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  async function write<T>(path:string,method:string,body?:unknown){
    setBusy(true);setError('')
    try{
      const result=await api<T>('/admin'+path,method,body)
      for(const key of ['admin','list','product','metadata','storefront','home-edit','lookbooks','recently-viewed','recently-viewed-guest'])void cache.invalidateQueries({queryKey:[key]})
      useShop.getState().toast('Store updated')
      return result
    }catch(e){setError(errorText(e));return undefined}
    finally{setBusy(false)}
  }
  return {write,error,busy}
}
export function Table({headers,children}:{headers:string[];children:ReactNode}){
  return <div className="table-wrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
export function Heading({title,children}:{title:string;children?:ReactNode}){return <div className="admin-heading"><h1>{title}</h1>{children}</div>}
export function Result({loading,error,children}:{loading:boolean;error:unknown;children:ReactNode}){return loading?<Loading/>:error?<StatusMessage error={error}/>:<>{children}</>}
export async function uploadImage(file:File){
  const data=new FormData();data.append('file',file)
  return (await api<{url:string}>('/admin/upload','POST',data)).url
}
