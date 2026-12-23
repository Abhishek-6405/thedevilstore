import { useEffect, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ArrowUpRight, SlidersHorizontal, X } from 'lucide-react'
import { api, type Metadata, type Product, useShop } from './data'
import { Empty, Grid, Loading, Meta, Overlay, Photo, photoSizes, StatusMessage } from './ui'

const edits:Record<string,{title:string;edit?:string;audience?:string;desc:string}> = {
  '/shop':{title:'SHOP ALL',desc:'The complete Devil Store line. Explore heavyweight staples, sharp layers and everyday utility.'},
  '/men':{title:'MEN',audience:'men',desc:'Streetwear cut for movement, built with substance.'},
  '/women':{title:'WOMEN',audience:'women',desc:'Considered silhouettes and uncompromising everyday layers.'},
  '/unisex':{title:'UNISEX',audience:'unisex',desc:'Shared essentials, generous cuts and room to make them your own.'},
  '/new-arrivals':{title:'NEW ARRIVALS',edit:'new',desc:'The latest releases from The Devil Store.'},
  '/best-sellers':{title:'BEST SELLERS',edit:'bestsellers',desc:'The pieces that keep coming back.'},
  '/trending':{title:'TRENDING',edit:'trending',desc:'Explore what’s moving through the store now.'},
  '/search':{title:'SEARCH',desc:'Find a piece by name, style or SKU.'}
}
export const useMetadata=()=>useQuery({queryKey:['metadata'],queryFn:()=>api<Metadata>('/catalog'),staleTime:120_000})
const names:Record<string,string>={category:'Category',size:'Size',color:'Colour',collection:'Collection',minimum:'Min price',maximum:'Max price',stock:'In stock',rating:'Rating'}
export default function Shop(){
  const location=useLocation(),{slug}=useParams(),[params,setParams]=useSearchParams()
  const meta=useMetadata()
  const group=meta.data?.collections.find(c=>c.slug===slug)
  const edit=edits[location.pathname]??{title:group?.name.toUpperCase()??'COLLECTION',desc:group?.description??''}
  const [drawer,setDrawer]=useState(false)
  const q=params.get('q')??''
  const [search,setSearch]=useState(q)
  useEffect(()=>setSearch(q),[q])
  useEffect(()=>{
    if(search===q)return
    const timer=setTimeout(()=>{setParams(previous=>{const next=new URLSearchParams(previous);search.trim()?next.set('q',search.trim()):next.delete('q');next.delete('page');return next},{replace:true})},300)
    return ()=>clearTimeout(timer)
  },[q,search,setParams])
  const request=new URLSearchParams(params)
  if(slug)request.set('collection',slug)
  if(edit.audience)request.set('audience',edit.audience)
  if(edit.edit)request.set('edit',edit.edit)
  const page=Math.max(1,Number(params.get('page'))||1)
  const query=useQuery({queryKey:['list',request.toString()],queryFn:()=>api<{items:Product[];total:number;limit:number}>('/products?'+request),placeholderData:keepPreviousData})
  function set(key:string,value:string){setParams(previous=>{const next=new URLSearchParams(previous);value?next.set(key,value):next.delete(key);if(key!=='page')next.delete('page');return next})}
  const filters=(inDrawer:boolean)=><div className="filters"><div className="filter-heading"><strong>FILTERS</strong><button className="plain-link" onClick={()=>setParams(q?{q}:{})}>Clear all</button></div>
    {(['category','size','color','collection'] as const).filter(key=>!slug||key!=='collection').map(key=>{
      const data=key==='category'?meta.data?.categories:key==='collection'?meta.data?.collections:key==='size'?meta.data?.sizes:meta.data?.colors
      return <label key={key}>{names[key]}<select value={params.get(key)??''} onChange={e=>set(key,e.target.value)}><option value="">All</option>{data?.map(option=><option key={option.id} value={'slug'in option?String(option.slug):option.id}>{option.name}</option>)}</select></label>
    })}
    <div className="prices-filter">{['minimum','maximum'].map(key=><label key={key}>{names[key]}<input type="number" min="0" key={params.get(key)??''} defaultValue={params.get(key)??''} placeholder="Any" onBlur={e=>{if(e.target.validity.valid)set(key,e.target.value)}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>)}</div>
    <label>Rating<select value={params.get('rating')??''} onChange={e=>set('rating',e.target.value)}><option value="">Any rating</option>{[5,4,3,2,1].map(value=><option value={value} key={value}>{value} stars and up</option>)}</select></label>
    <label className="check"><input type="checkbox" checked={params.get('stock')==='true'} onChange={e=>set('stock',e.target.checked?'true':'')}/>In stock only</label>
    {inDrawer&&<button className="btn light" onClick={()=>setDrawer(false)}>SHOW PRODUCTS <ArrowRight size={16}/></button>}
  </div>
  if(slug&&meta.isSuccess&&!group)return <Empty title="COLLECTION UNAVAILABLE" body="Explore the current collection lineup." to="/collections" action="VIEW COLLECTIONS"/>
  const chips=Object.keys(names).filter(key=>params.has(key))
  const chipValue=(key:string)=>{
    const value=params.get(key)
    if(key==='color'||key==='size')return (key==='color'?meta.data?.colors:meta.data?.sizes)?.find(entry=>String(entry.id)===value)?.name??value
    if(key==='category'||key==='collection')return (key==='category'?meta.data?.categories:meta.data?.collections)?.find(entry=>entry.slug===value)?.name??value
    return key==='stock'?'':value
  }
  return <><Meta title={edit.title} description={edit.desc} image={group?.image}/>
    <div className={'page-hero '+(group?'collection-hero':'')}>{group&&<Photo eager src={group.image}/>}<div className="shell"><div className="eyebrow"><Link to="/">HOME</Link> / {slug?'COLLECTIONS':'THE STORE'}</div><h1>{edit.title}</h1><p>{edit.desc}</p></div></div>
    <section className="shell shop-layout"><aside>{filters(false)}</aside><div className="shop-grid">
      <div className="shop-controls"><button className="btn outline mobile-filter" onClick={()=>setDrawer(true)}><SlidersHorizontal size={17}/> FILTERS</button><input aria-label="Search this catalogue" type="search" placeholder="Search products" value={search} onChange={e=>setSearch(e.target.value)}/><label className="sort"><span>Sort by</span><select aria-label="Sort products" value={params.get('sort')??''} onChange={e=>set('sort',e.target.value)}><option value="">Newest</option><option value="low">Price low to high</option><option value="high">Price high to low</option><option value="popular">Popularity</option><option value="rating">Rating</option></select></label></div>
      <div className="results-meta"><p aria-live="polite">{query.data?.total??0} products{q&&' for “'+q+'”'}</p><div>{chips.map(key=><button className="chip" key={key} onClick={()=>set(key,'')}>{names[key]} {chipValue(key)} <X size={13}/></button>)}</div></div>
      {query.isLoading?<Loading/>:query.error?<StatusMessage error={query.error}/>:query.data?.items.length?<Grid sizes={photoSizes.shop} items={query.data.items}/>:<Empty title="NO MATCHES" body="Try another search or clear your filters." to={location.pathname} action="CLEAR FILTERS"/>}
      {query.data&&query.data.total>query.data.limit&&<div className="pagination"><button className="icon" aria-label="Previous page" disabled={page<2} onClick={()=>{set('page',String(page-1));window.scrollTo(0,0)}}><ArrowLeft size={19}/></button><span>Page {page} of {Math.ceil(query.data.total/query.data.limit)}</span><button className="icon" aria-label="Next page" disabled={page>=Math.ceil(query.data.total/query.data.limit)} onClick={()=>{set('page',String(page+1));window.scrollTo(0,0)}}><ArrowRight size={19}/></button></div>}
    </div></section>
    <Overlay open={drawer} close={()=>setDrawer(false)} title="PRODUCT FILTERS" drawer>{filters(true)}</Overlay>
  </>
}
export function Collections(){
  const query=useMetadata()
  return <><Meta title="Collections"/><div className="page-hero"><div className="shell"><div className="eyebrow">THE STORE / COLLECTIONS</div><h1>COLLECTIONS</h1><p>Explore the distinct lines that make up The Devil Store.</p></div></div><section className="shell section"><StatusMessage error={query.error}/>{query.isLoading?<Loading/>:<div className="collection-grid">{query.data?.collections.map((group,index)=><Link className="category-card feedback-enter" style={{animationDelay:Math.min(index,3)*55+'ms'}} to={'/collections/'+group.slug} key={group.slug}><Photo sizes={photoSizes.collection} src={group.image} alt={group.name}/><div><div><h3>{group.name}</h3><p>{group.description}</p></div><span className="circle-arrow"><ArrowUpRight/></span></div></Link>)}</div>}</section></>
}
export function Wishlist(){
  const ids=useShop(s=>s.wishes)
  const query=useQuery({queryKey:['wishlist',ids],queryFn:()=>api<Product[]>('/account/catalogue-items','POST',{ids}),enabled:ids.length>0,placeholderData:keepPreviousData})
  const items=query.data?.filter(item=>ids.includes(item.id))??[]
  return <><Meta title="Wishlist"/><div className="page-hero"><div className="shell"><div className="eyebrow">YOUR EDIT</div><h1>WISHLIST</h1><p>Keep the pieces you have your eye on in one place.</p></div></div><section className="shell section"><Grid items={items} animateRemoval/>{query.error?<StatusMessage error={query.error}/>:query.isLoading?<Loading/>:!items.length&&<Empty title="NOTHING SAVED YET" body="Tap the heart on a product to save it."/ >}</section></>
}

