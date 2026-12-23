import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { api, type Product, useUser } from './data'
import { Empty, Grid, Loading, Meta, SectionTitle, StatusMessage } from './ui'

const limit=12
const accountKey=(id:number|undefined)=>['recently-viewed',id]
type View={product_id:number;viewed_at:string}
type AccountView=View&{product:Product}
type History={guest:View[];pending:Record<number,View[]>}

function newest(views:View[]){
  const sorted=[...views].sort((a,b)=>Date.parse(b.viewed_at)-Date.parse(a.viewed_at))
  const seen=new Set<number>()
  return sorted.filter(view=>{
    if(seen.has(view.product_id))return false
    seen.add(view.product_id)
    return true
  }).slice(0,limit)
}

function previousGuestViews():View[]{
  try{
    const legacy=JSON.parse(localStorage.getItem('devil-store-v1')??'null')?.state?.recent
    if(!Array.isArray(legacy))return []
    return newest(legacy.flatMap((product,index)=>Number.isInteger(product?.id)&&product.id>0
      ?[{product_id:product.id,viewed_at:new Date(Date.UTC(2000,0,1)-index).toISOString()}]:[]))
  }catch{return []}
}

const useHistory=create<History>()(persist(()=>({guest:previousGuestViews(),pending:{}}),{name:'devil-recent-v1'}))
const noViews:View[]=[]
const flights=new Map<number,Promise<void>>()

export function useTrackRecent(product?:Product){
  const {user,ready}=useUser()
  const {key}=useLocation()
  const lastVisit=useRef('')
  const productId=product?.id
  useEffect(()=>{
    if(!ready||!productId||lastVisit.current===key+':'+productId)return
    lastVisit.current=key+':'+productId
    const view={product_id:productId,viewed_at:new Date().toISOString()}
    if(user){
      const userId=user.id
      useHistory.setState(state=>({pending:{...state.pending,[userId]:newest([view,...(state.pending[userId]??[])])}}))
    }else{
      useHistory.setState(state=>({guest:newest([view,...state.guest])}))
    }
  },[key,productId,ready,user])
}

export function useRecentSync(){
  const userId=useUser(state=>state.user?.id)
  const guest=useHistory(state=>state.guest)
  const pending=useHistory(state=>userId===undefined?noViews:state.pending[userId]??noViews)
  const client=useQueryClient()
  useEffect(()=>{
    if(userId===undefined||(!guest.length&&!pending.length))return
    let retry:number|undefined
    let disposed=false
    const send=()=>{
      if(disposed||useUser.getState().user?.id!==userId)return
      const previous=flights.get(userId)
      if(previous){
        void previous.catch(()=>undefined).then(send)
        return
      }
      const snapshot=useHistory.getState()
      const personal=snapshot.pending[userId]??noViews
      const views=newest([...personal,...snapshot.guest])
      if(!views.length)return
      const request=api<AccountView[]>('/account/recently-viewed','POST',{views}).then(async history=>{
        if(useUser.getState().user?.id!==userId)return
        await client.cancelQueries({queryKey:accountKey(userId)})
        client.setQueryData(accountKey(userId),history)
        useHistory.setState(state=>{
          const outstanding={...state.pending}
          const remaining=(outstanding[userId]??noViews).filter(view=>!personal.includes(view))
          if(remaining.length)outstanding[userId]=remaining
          else delete outstanding[userId]
          return {guest:state.guest.filter(view=>!snapshot.guest.includes(view)),pending:outstanding}
        })
      }).finally(()=>flights.delete(userId))
      flights.set(userId,request)
      void request.catch(()=>{if(!disposed)retry=window.setTimeout(send,15_000)})
    }
    const timer=window.setTimeout(send,180)
    window.addEventListener('online',send)
    return ()=>{
      disposed=true
      clearTimeout(timer)
      clearTimeout(retry)
      window.removeEventListener('online',send)
    }
  },[client,guest,pending,userId])
}

function useRecentItems(exclude?:number){
  const {user,ready}=useUser()
  const guest=useHistory(state=>state.guest)
  const ids=guest.map(entry=>entry.product_id).filter(id=>id!==exclude)
  const query=useQuery<Product[]>({
    queryKey:['recently-viewed-guest',ids],
    queryFn:async()=>{
      const products=await api<Product[]>('/account/catalogue-items','POST',{ids})
      const byId=new Map(products.map(product=>[product.id,product]))
      return ids.flatMap(id=>{const product=byId.get(id);return product?[product]:[]})
    },
    enabled:ready&&!user&&ids.length>0,staleTime:120_000,
  })
  const account=useQuery<AccountView[]>({
    queryKey:accountKey(user?.id),queryFn:()=>api<AccountView[]>('/account/recently-viewed'),
    enabled:ready&&!!user,staleTime:60_000,
  })
  const active=user?account:query
  const items=user?(account.data??[]).map(item=>item.product).filter(product=>product.id!==exclude):query.data??[]
  return {items,loading:!ready||active.isLoading,error:active.error}
}

export function RecentShelf({current}:{current:number}){
  const {items}=useRecentItems(current)
  if(!items.length)return null
  return <section className="section"><SectionTitle title="RECENTLY VIEWED" to="/recently-viewed"/><Grid items={items.slice(0,4)} showAvailability/></section>
}

export default function RecentPage(){
  const history=useRecentItems()
  return <><Meta title="Recently viewed"/>
    <div className="page-hero"><div className="shell"><div className="eyebrow">YOUR EDIT</div><h1>RECENTLY VIEWED</h1><p>Find the pieces you looked at most recently.</p></div></div>
    <section className="shell section">{history.loading?<Loading/>:history.error?<StatusMessage error={history.error}/>:history.items.length
      ?<Grid items={history.items} showAvailability/>:<Empty title="NO RECENT VIEWS" body="Products you view will appear here."/>}</section>
  </>
}

