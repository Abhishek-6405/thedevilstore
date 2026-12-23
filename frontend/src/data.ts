import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Variant = {id:number; sku:string; size:string; size_id:number; color:string; color_id:number; hex:string; stock:number}
export type Product = {id:number; sku:string; name:string; slug:string; description:string; price:number; sale_price:number|null; category_id:number; collection_id:number; audience:string; material:string; care:string; weight:number; tags:string[]; images:{url:string;alt:string}[]; variants:Variant[]; rating:number; review_count:number; featured:boolean; bestseller:boolean; is_new:boolean; active?:boolean; seo_title:string; seo_description:string; reviews?:Review[]; related?:Product[]}
export type Review={name:string;rating:number;body:string;product?:string}
export type Group={id:number;name:string;slug:string;image:string;description:string}
export type Metadata={categories:Group[];collections:Group[];sizes:{id:number;name:string}[];colors:{id:number;name:string;hex:string}[]}
export type Banner={eyebrow:string;title:string;subtitle:string;image:string;link:string}
export type Storefront={store:{name:string;email:string;free_shipping:number;shipping:number;express:number;tax_percent:number;cod:boolean;announcements:string[];social:Record<string,string>};banners:Record<string,Banner>;content:Record<string,{title:string;body:string}>;testimonials:Review[];online_payment:boolean}
export type User={id:number;name:string;email:string;role:string}
export type Address={id?:number;name:string;phone:string;line1:string;line2:string;city:string;state:string;pin:string;gst:string}
export type Totals={subtotal:number|string;discount:number|string;shipping:number|string;tax:number|string;total:number|string;free_shipping?:number|string}
export type Order=Totals & {reference:string;email:string;address:Address;status:string;delivery:string;created_at:string;items:{name:string;sku:string;size:string;color:string;price:number;quantity:number}[];payment:{method:string;status:string}}
export type BagItem={variant_id:number;quantity:number;product:Product}
type Auth={access_token:string;user:User}
const apiOrigin=import.meta.env.VITE_API_ORIGIN as string
const credentials=apiOrigin?'include':'same-origin'
export const usesExternalApi=()=>Boolean(apiOrigin&&apiOrigin!==window.location.origin)
export const mediaUrl=(path:string)=>path.startsWith('/uploads/')?apiOrigin+path:path

let token=''
let refreshPromise:Promise<Auth|null>|undefined
export const useUser=create<{user:User|null;ready:boolean}>(()=>({user:null,ready:false}))

export function setAuth(auth:Auth|null){
  token=auth?.access_token??''
  useUser.setState({user:auth?.user??null,ready:true})
}
export function refresh(){
  if (!refreshPromise) refreshPromise=fetch(apiOrigin+'/api/auth/refresh',{method:'POST',credentials})
    .then(async r=>r.ok?await r.json() as Auth:null).catch(()=>null)
    .then(auth=>{setAuth(auth);return auth}).finally(()=>{refreshPromise=undefined})
  return refreshPromise
}
export async function api<T>(path:string,method='GET',body?:unknown,retry=true):Promise<T>{
  const headers:Record<string,string>={}
  const suppliedToken=token
  if(suppliedToken) headers.Authorization='Bearer '+suppliedToken
  if(body!==undefined && !(body instanceof FormData)) headers['Content-Type']='application/json'
  const response=await fetch(apiOrigin+'/api'+path,{method,headers,credentials,body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body)})
  if(response.status===401&&retry&&suppliedToken&&token&&!path.startsWith('/auth/')){
    if(token!==suppliedToken||await refresh())return api<T>(path,method,body,false)
  }
  if(response.status===204)return undefined as T
  if(!response.headers.get('content-type')?.includes('json'))throw new Error('The store API is unavailable. Please try again later.')
  const result=await response.json()
  if(!response.ok){
    const detail=result.detail
    throw new Error(Array.isArray(detail)?detail.map(d=>d.loc?.slice(1).join(' ')+ ' ' + d.msg).join('. '):typeof detail==='string'?detail:'The request could not be completed.')
  }
  return result as T
}

type ShopState={bag:BagItem[];wishes:number[];coupon:string;cartOpen:boolean;quick:Product|null;notice:string;
    add:(p:Product,v:Variant,q:number)=>boolean; quantity:(id:number,q:number)=>void; changeVariant:(from:number,to:number)=>void; toggle:(id:number)=>void; toast:(s:string)=>void}
let sync=Promise.resolve()
let notices: ReturnType<typeof setTimeout>
function saveBag(items:BagItem[]){
  const userId=useUser.getState().user?.id
  if(!userId)return
  sync=sync.then(async()=>{if(useUser.getState().user?.id===userId)await api('/account/cart','PUT',{items:items.map(({variant_id,quantity})=>({variant_id,quantity}))})})
    .catch(()=>{useShop.getState().toast('Your bag is saved on this device. Sync failed.')})
}
function saveWishes(ids:number[]){
  const userId=useUser.getState().user?.id
  if(!userId)return
  sync=sync.then(async()=>{if(useUser.getState().user?.id===userId)await api('/account/wishlist','PUT',{ids})})
    .catch(()=>{useShop.getState().toast('Your wishlist is saved on this device. Sync failed.')})
}
export const useShop=create<ShopState>()(persist((set,get)=>({
  bag:[],wishes:[],coupon:'',cartOpen:false,quick:null,notice:'',
  add:(product,variant,quantity)=>{
    const bag=[...get().bag]
    const existing=bag.find(item=>item.variant_id===variant.id)
    const units=(existing?.quantity??0)+quantity
    if(units>Math.min(10,variant.stock)){get().toast('That quantity is unavailable.');return false}
    if(existing)bag[bag.indexOf(existing)]={...existing,quantity:units,product}
    else bag.push({variant_id:variant.id,quantity,product})
    set({bag,cartOpen:true,quick:null})
    saveBag(bag)
    get().toast('Added to your bag')
    return true
  },
  quantity:(id,quantity)=>{
    const bag=get().bag.flatMap(item=>item.variant_id!==id?[item]:quantity>0?[{...item,quantity:Math.min(quantity,10,item.product.variants.find(v=>v.id===id)?.stock??quantity)}]:[])
    set({bag});saveBag(bag)
  },
  changeVariant:(from,to)=>{
    if(from===to)return
    const previous=get().bag
    const item=previous.find(entry=>entry.variant_id===from)
    const variant=item?.product.variants.find(entry=>entry.id===to)
    if(!item||!variant)return
    const existing=previous.find(entry=>entry.variant_id===to)
    const units=item.quantity+(existing?.quantity??0)
    if(units>Math.min(10,variant.stock)){get().toast('That quantity is unavailable in the selected size or colour.');return}
    const bag=existing
      ?previous.filter(entry=>entry.variant_id!==from).map(entry=>entry.variant_id===to?{...entry,quantity:units}:entry)
      :previous.map(entry=>entry.variant_id===from?{...entry,variant_id:to}:entry)
    set({bag});saveBag(bag)
  },
  toggle:id=>{
    const previous=get().wishes
    const wishes=previous.includes(id)?previous.filter(value=>value!==id):[...previous,id]
    set({wishes});saveWishes(wishes);get().toast(previous.includes(id)?'Removed from wishlist':'Saved to wishlist')
  },
  toast:notice=>{clearTimeout(notices);set({notice});notices=setTimeout(()=>set({notice:''}),3200)}
}),{name:'devil-store-v1',partialize:({bag,wishes,coupon})=>({bag,wishes,coupon})}))

export async function hydrateShop(){
  const {bag,wishes}=useShop.getState()
  const [remoteBag,remoteWishes]=await Promise.all([
    bag.length?api<BagItem[]>('/account/cart?merge=true','PUT',{items:bag.map(({variant_id,quantity})=>({variant_id,quantity}))}):api<BagItem[]>('/account/cart'),
    wishes.length?api<Product[]>('/account/wishlist?merge=true','PUT',{ids:wishes}):api<Product[]>('/account/wishlist')
  ])
  useShop.setState({bag:remoteBag,wishes:remoteWishes.map(p=>p.id)})
}
export async function logout(){
  await sync
  await api('/auth/logout','POST')
  setAuth(null);useShop.setState({bag:[],wishes:[],coupon:'',cartOpen:false,quick:null})
}
export const afterBagSync=()=>sync
export const inr=(amount:number|string)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:Number(amount)%1===0?0:2}).format(Number(amount))
export const price=(product:Product)=>product.sale_price??product.price
export const itemsForApi=(bag:BagItem[])=>bag.map(({variant_id,quantity})=>({variant_id,quantity}))
export const errorText=(error:unknown)=>error instanceof Error?error.message:'Something went wrong. Please try again.'
export const statuses:Record<string,string>={payment_review:'Late payment needs review',awaiting_payment:'Awaiting payment',confirmed:'Confirmed',processing:'Processing',shipped:'Shipped',delivered:'Delivered',cancelled:'Cancelled',refunded:'Refunded',expired:'Expired',cod_due:'Cash due on delivery',paid:'Paid',refund_pending:'Refund pending',refund_failed:'Refund needs review',pending:'Pending'}

