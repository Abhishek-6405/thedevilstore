import { useEffect, useId, useRef, type ReactNode, type Ref } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react'
import { ArrowUpRight, Heart, X } from 'lucide-react'
import { inr, mediaUrl, price, type Product, useShop } from './data'
import { beat, duration, easeOut, fadeIn, revealViewport, riseIn, tap } from './motion-system'
import imageVariants from './image-variants.json'

export const photoSizes = {
  full: '100vw',
  category: '(max-width: 600px) 33vw, (max-width: 1680px) 31vw, 510px',
  collection: '(max-width: 1680px) 46vw, 770px',
  card: '(max-width: 600px) 47vw, (max-width: 840px) 30vw, 24vw',
  shop: '(max-width: 600px) 47vw, (max-width: 840px) 31vw, (max-width: 1100px) 25vw, 21vw',
  gallery: '(max-width: 600px) 94vw, 47vw',
  dialog: '(max-width: 600px) 90vw, 350px',
  zoom: '(max-width: 600px) 90vw, 700px'
} as const

export function Mark({className=''}:{className?:string}){
  return <svg className={className} aria-hidden="true" viewBox="0 0 64 64" fill="currentColor"><path d="M8 8l14 11h20L56 8l-5 20-8 13-11 15-11-15-8-13zm12 18 8 10-5-1zm24 0-3 9-5 1z" fillRule="evenodd"/></svg>
}
export function Brand(){return <Link to="/" className="brand" aria-label="The Devil Store home"><Mark/><span>THE DEVIL<span className="brand-store"> STORE</span></span></Link>}
type PhotoSource={width:number;height:number;galleryPosition?:string;variants:{width:number;url:string}[]}
const sources:Partial<Record<string,PhotoSource>>=imageVariants
export function Photo({src,mobileSrc,alt='',eager=false,priority=false,sizes=photoSizes.full,className='',gallery=false}:{
  src?:string;mobileSrc?:string;alt?:string;eager?:boolean;priority?:boolean;sizes?:string;className?:string;gallery?:boolean
}){
  const source=mediaUrl(src||'/images/fallback.webp')
  const local=sources[source]
  const mobile=mobileSrc?sources[mobileSrc]:undefined
  const candidates=(entry:PhotoSource)=>entry.variants.map(({width,url})=>url+' '+width+'w').join(', ')
  const image=<img key={source} src={source} alt={alt} className={className} loading={eager?'eager':'lazy'} decoding="async"
    fetchPriority={priority?'high':undefined} width={local?.width} height={local?.height}
    style={gallery&&local?.galleryPosition?{objectPosition:local.galleryPosition}:undefined}
    sizes={local?sizes:undefined} srcSet={local?candidates(local):undefined}
    onError={e=>{
      const image=e.currentTarget
      if(image.currentSrc.endsWith('/fallback.webp'))return
      image.parentElement?.querySelector('source')?.removeAttribute('srcset')
      image.removeAttribute('srcset')
      image.removeAttribute('sizes')
      image.src=image.currentSrc===new URL(source,window.location.origin).href?'/images/fallback.webp':source
    }}/>
  return mobile?<picture key={source}><source media="(max-width: 600px)" srcSet={candidates(mobile)} sizes="100vw" width={mobile.width} height={mobile.height}/>{image}</picture>:image
}
export function Reveal({children,className=''}:{children:ReactNode;className?:string}){
  const reduced=useReducedMotion()
  return <motion.div className={className} initial={reduced?false:{opacity:.42,y:16}} whileInView={riseIn}
    viewport={revealViewport} transition={{duration:duration.reveal,ease:easeOut}}>{children}</motion.div>
}
export function SectionTitle({label,title,to,action='VIEW ALL'}:{label?:string;title:string;to?:string;action?:string}){
  return <div className="section-title"><div>{label&&<div className="eyebrow">{label}</div>}<h2>{title}</h2></div>{to&&<Link className="text-link" to={to}>{action}<ArrowUpRight size={16}/></Link>}</div>
}
export function Empty({title,body,to='/shop',action='EXPLORE THE SHOP',level=2}:{title:string;body:string;to?:string;action?:string;level?:1|2}){
  return <div className="empty feedback-enter"><Mark/>{level===1?<h1>{title}</h1>:<h2>{title}</h2>}<p>{body}</p><Link className="btn light" to={to}>{action}<ArrowUpRight size={16}/></Link></div>
}
export function StatusMessage({error}:{error?:unknown}){
  if(!error)return null
  const message=error instanceof Error?error.message:String(error)
  return <p className="form-error feedback-enter" role="alert" key={message}>{message}</p>
}
export function Loading(){return <div className="skeleton" aria-label="Loading" role="status"><span/><span/><span/><span/></div>}
function DialogPanel({dialog,heading,drawer,reduced,children}:{
  dialog:Ref<HTMLDivElement>;heading:string;drawer:boolean;reduced:boolean|null;children:ReactNode
}){
  const present=useIsPresent()
  const offset=drawer?{x:'100%'}:{y:18,scale:.985}
  return <motion.div ref={dialog} role="dialog" aria-modal={present?true:undefined}
    aria-labelledby={heading} aria-hidden={!present||undefined} inert={!present} tabIndex={-1}
    className={drawer?'dialog drawer':'dialog'} initial={reduced?false:offset}
    animate={{x:0,y:0,scale:1}} exit={reduced?{}:offset}
    transition={{duration:reduced?0:duration.overlay,ease:easeOut}} onClick={e=>e.stopPropagation()}>
    {children}
  </motion.div>
}
export function Overlay({open,close,title,children,drawer=false}:{open:boolean;close:()=>void;title:string;children:ReactNode;drawer?:boolean}){
  const dialog=useRef<HTMLDivElement>(null)
  const closeRef=useRef(close)
  closeRef.current=close
  const heading=useId()
  const reduced=useReducedMotion()
  useEffect(()=>{
    if(!open)return
    const previous=document.activeElement as HTMLElement
    const overflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    const callback=(event:KeyboardEvent)=>{
      if(event.key==='Escape')closeRef.current()
      if(event.key==='Tab'){
        const focusable=Array.from(dialog.current?.querySelectorAll<HTMLElement>('a[href], input, select, textarea, button:not([disabled]), [tabindex="0"]')??[]).filter(el=>el.getClientRects().length)
        const first=focusable[0],last=focusable.at(-1)
        if(!first){event.preventDefault();return}
        if(event.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){event.preventDefault();last?.focus()}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
      }
    }
    document.addEventListener('keydown',callback)
    const focusFrame=requestAnimationFrame(()=>dialog.current?.focus())
    return ()=>{cancelAnimationFrame(focusFrame);document.removeEventListener('keydown',callback);document.body.style.overflow=overflow;previous?.focus()}
  },[open])
  const transition={duration:reduced?0:duration.overlay,ease:easeOut}
  return <AnimatePresence>{open&&<motion.div className="overlay" initial={reduced?false:{opacity:0}} animate={fadeIn} exit={{opacity:0}} transition={transition} onClick={close}>
    <DialogPanel dialog={dialog} heading={heading} drawer={drawer} reduced={reduced}>
      <div className="dialog-head"><h2 id={heading}>{title}</h2><button className="icon" aria-label="Close dialog" onClick={close}><X/></button></div>{children}
    </DialogPanel>
  </motion.div>}</AnimatePresence>
}
export function Price({product}:{product:Product}){
  return <span className="price">{inr(price(product))}{product.sale_price!==null&&<del>{inr(product.price)}</del>}</span>
}
function ProductCard({product:p,index,sizes,showAvailability,ref}:{product:Product;index:number;sizes:string;showAvailability:boolean;ref?:Ref<HTMLElement>}){
  const wished=useShop(s=>s.wishes.includes(p.id));const toggle=useShop(s=>s.toggle)
  const reduced=useReducedMotion()
  const colors=[...new Map(p.variants.map(v=>[v.color,v.hex])).entries()]
  const stock=p.variants.some(v=>v.stock>0)
  const discount=p.sale_price!==null?Math.round((1-p.sale_price/p.price)*100):0
  return <motion.article ref={ref} className="product-card" initial={reduced?false:{opacity:.28,y:13}} whileInView={riseIn}
    viewport={revealViewport} exit={reduced?undefined:{opacity:0,y:-7,transition:{duration:duration.feedback}}}
    transition={{duration:duration.reveal,ease:easeOut,delay:Math.min(index%4,3)*.055}}>
    <div className="product-image">
      <Link to={'/product/'+p.slug} aria-label={p.name}><Photo sizes={sizes} src={p.images[0]?.url} alt={p.images[0]?.alt??p.name}/>{p.images[1]&&<Photo sizes={sizes} src={p.images[1].url} className="second-image"/>}</Link>
      <div className="badges">{p.is_new?<span>NEW</span>:p.bestseller?<span>BEST SELLER</span>:null}{discount>0&&<span className="sale">−{discount}%</span>}</div>
      <motion.button whileTap={tap} aria-label={wished?'Remove '+p.name+' from wishlist':'Save '+p.name+' to wishlist'} aria-pressed={wished} className={'icon wish '+(wished?'selected':'')} onClick={()=>toggle(p.id)}><motion.span initial={false} animate={wished&&!reduced?beat:{scale:1}} transition={{duration:.35,ease:easeOut}}><Heart size={18} fill={wished?'currentColor':'none'}/></motion.span></motion.button>
      <div className="quick-actions"><button onClick={()=>useShop.setState({quick:p})}>QUICK VIEW</button><button disabled={!stock} onClick={()=>useShop.setState({quick:p})}>{stock?'QUICK ADD':'SOLD OUT'}</button></div>
    </div>
    <div className="product-info"><Link to={'/product/'+p.slug}>{p.name}</Link><Price product={p}/></div>
    <div className="product-bottom"><span className="swatches">{colors.map(([name,hex])=><span key={name} role="img" style={{background:hex}} title={name} aria-label={name}/>)}</span>{p.review_count>0&&<small>★ {p.rating} ({p.review_count})</small>}{!stock?<small>Sold out</small>:showAvailability&&<small>In stock</small>}</div>
  </motion.article>
}
export function Grid({items,sizes=photoSizes.card,animateRemoval=false,showAvailability=false}:{items:Product[];sizes?:string;animateRemoval?:boolean;showAvailability?:boolean}){
  const cards=items.map((product,index)=><ProductCard key={product.id} product={product} index={index} sizes={sizes} showAvailability={showAvailability}/>)
  return <div className="product-grid">{animateRemoval?<AnimatePresence mode="popLayout">{cards}</AnimatePresence>:cards}</div>
}
export function Meta({title,description,image,structured,noIndex=false}:{title:string;description?:string;image?:string;structured?:object;noIndex?:boolean}){
  const pathname=useLocation().pathname
  useEffect(()=>{
    document.title=title.includes('The Devil Store')?title:title+' | The Devil Store'
    const desc=description??'Independent streetwear. Explore new collections, heavyweight essentials and statement layers from The Devil Store.'
    const url=window.location.origin+pathname
    const absoluteImage=new URL(mediaUrl(image??'/images/hero.webp'),window.location.origin).href
    const privatePage=/^\/(?:admin|account|cart|checkout|order-confirmation|login|register|forgot-password|reset-password|wishlist|recently-viewed|search)(?:\/|$)/.test(pathname)
    for(const [name,content] of Object.entries({description:desc,robots:privatePage||noIndex?'noindex, follow':'index, follow','og:title':document.title,'og:description':desc,'og:image':absoluteImage,'og:url':url,'og:type':pathname.startsWith('/product/')&&structured?'product':'website','twitter:card':'summary_large_image','twitter:title':document.title,'twitter:description':desc,'twitter:image':absoluteImage})){
      const attr=name.startsWith('og:')?'property':'name'
      let node=document.head.querySelector<HTMLMetaElement>('meta['+attr+'="'+name+'"]')
      if(!node){node=document.createElement('meta');node.setAttribute(attr,name);document.head.append(node)}
      node.content=content
    }
    let canonical=document.head.querySelector<HTMLLinkElement>('link[rel=canonical]')
    if(!canonical){canonical=document.createElement('link');canonical.rel='canonical';document.head.append(canonical)}
    canonical.href=url
    const script=document.createElement('script');script.type='application/ld+json'
    const graph:object[]=[{'@type':'Organization',name:'The Devil Store',url:window.location.origin,logo:window.location.origin+'/favicon.svg'}]
    if(pathname!=='/')graph.push({'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'Home',item:window.location.origin},{'@type':'ListItem',position:2,name:title,item:url}]})
    if(structured)graph.push(structured)
    script.textContent=JSON.stringify({'@context':'https://schema.org','@graph':graph});document.head.append(script)
    return ()=>script.remove()
  },[title,description,image,pathname,structured,noIndex])
  return null
}

