import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowLeft, ArrowUpRight, Truck, ZoomIn } from 'lucide-react'
import { api, errorText, mediaUrl, price, type Product, useUser } from './data'
import { Empty, Grid, Loading, Meta, Overlay, Photo, photoSizes, Reveal, SectionTitle, StatusMessage } from './ui'
import { ProductChoices } from './product-choices'
import { duration, easeOut, fadeIn } from './motion-system'
import { RecentShelf, useTrackRecent } from './recent'

function Delivery(){
  const [pin,setPin]=useState(''),[message,setMessage]=useState(''),[loading,setLoading]=useState(false)
  return <form className="delivery-form" onSubmit={async e=>{
    e.preventDefault();setLoading(true)
    try{const d=await api<{start:string;end:string}>('/delivery/'+pin);const date=(s:string)=>new Date(s+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'});setMessage('Estimated delivery '+date(d.start)+' – '+date(d.end)+'.')}
    catch(error){setMessage(errorText(error))}
    finally{setLoading(false)}
  }}><label htmlFor="delivery-pin"><Truck size={18}/> CHECK DELIVERY</label><div><input id="delivery-pin" type="text" inputMode="numeric" pattern="[1-9][0-9]{5}" value={pin} onChange={e=>setPin(e.target.value)} required maxLength={6} placeholder="Enter Indian PIN code"/><button className="btn outline" disabled={loading}>CHECK</button></div>{message&&<p role="status">{message}</p>}</form>
}
function ReviewForm({product}:{product:Product}){
  const user=useUser(s=>s.user)
  const [message,setMessage]=useState('')
  if(!user)return <Link className="text-link" to="/login">SIGN IN TO WRITE A REVIEW <ArrowUpRight size={16}/></Link>
  return <form className="review-form" onSubmit={async e=>{
    e.preventDefault();const form=new FormData(e.currentTarget)
    try{await api('/products/'+product.slug+'/reviews','POST',{rating:Number(form.get('rating')),body:form.get('body')});setMessage('Your review is awaiting moderation.')}
    catch(error){setMessage(errorText(error))}
  }}><label>Rating<select name="rating">{[5,4,3,2,1].map(value=><option key={value}>{value}</option>)}</select></label><label>Your review<textarea name="body" minLength={10} maxLength={1500} required/></label><button className="btn outline">SUBMIT REVIEW</button>{message&&<p role="status">{message}</p>}</form>
}
function Detail({product:p}:{product:Product}){
  const [index,setIndex]=useState(0),[zoom,setZoom]=useState(false)
  const reduced=useReducedMotion()
  const [params]=useSearchParams()
  const img=p.images[index]
  const structured={'@type':'Product',name:p.name,description:p.description,sku:p.sku,image:p.images.map(i=>new URL(mediaUrl(i.url),window.location.origin).href),brand:{'@type':'Brand',name:'The Devil Store'},offers:{'@type':'Offer',price:price(p),priceCurrency:'INR',availability:'https://schema.org/'+(p.variants.some(v=>v.stock>0)?'InStock':'OutOfStock'),url:window.location.href},...(p.review_count?{aggregateRating:{'@type':'AggregateRating',ratingValue:p.rating,reviewCount:p.review_count}}:{})}
  return <div className="shell detail-page">
    <Meta title={p.seo_title||p.name} description={p.seo_description||p.description} image={p.images[0]?.url} structured={structured}/>
    <Link className="text-link back-link" to="/shop"><ArrowLeft size={15}/> BACK TO SHOP</Link>
    <div className="detail-grid"><div className="gallery"><button className="gallery-main" aria-label="Enlarge product image" onClick={()=>setZoom(true)}>
      <AnimatePresence initial={false}><motion.span className="gallery-frame" key={img?.url??'fallback'}
        initial={reduced?false:{opacity:0}} animate={fadeIn} exit={{opacity:0}} transition={{duration:reduced?0:duration.overlay,ease:easeOut}}>
        <Photo eager gallery={index===0} priority={index===0} sizes={photoSizes.gallery} src={img?.url} alt={img?.alt??p.name}/>
      </motion.span></AnimatePresence><span className="icon"><ZoomIn size={22}/></span></button>
      <div className="thumbnails">{p.images.map((image,i)=><button type="button" key={image.url} aria-label={image.alt} aria-pressed={index===i} onClick={()=>setIndex(i)}><Photo sizes="64px" src={image.url}/></button>)}</div>
    </div>
    <div className="detail-copy"><div className="eyebrow">{p.audience} · {p.sku}</div><h1>{p.name}</h1>{p.review_count>0&&<a href="#reviews" className="detail-rating">★ {p.rating} · {p.review_count} {p.review_count===1?'review':'reviews'}</a>}<p>{p.description}</p><ProductChoices product={p} initialVariantId={Number(params.get('variant'))}/><Delivery/><div className="accordion">
      <details open><summary>Material & care</summary><p>{p.material||'See garment label.'} {p.care}</p></details><details><summary>Product details</summary><p>{p.description} {p.weight>0&&'Approximate weight: '+p.weight+' g.'}</p></details><details><summary>Shipping & returns</summary><p>We deliver across India. See our <Link to="/shipping">shipping policy</Link> and <Link to="/returns">returns policy</Link>.</p></details></div></div></div>
    <section className="section" id="reviews"><SectionTitle title="CUSTOMER REVIEWS"/><div className="reviews-grid">{p.reviews?.length?p.reviews.map((r,i)=><article className="panel" key={i}><div className="stars" aria-label={r.rating+' out of 5'}>{'★'.repeat(r.rating)}</div><p>{r.body}</p><strong>{r.name}</strong></article>):<p>No published reviews yet.</p>}</div><ReviewForm product={p}/></section>
    {!!p.related?.length&&<section className="section"><Reveal><SectionTitle title="YOU MIGHT ALSO LIKE"/></Reveal><Grid items={p.related}/></section>}
    <RecentShelf current={p.id}/>
    <Overlay open={zoom} close={()=>setZoom(false)} title={p.name}><Photo sizes={photoSizes.zoom} className="zoom-image" src={img?.url} alt={img?.alt}/></Overlay>
  </div>
}
export default function ProductPage(){
  const {slug}=useParams()
  const query=useQuery({queryKey:['product',slug],queryFn:()=>api<Product>('/products/'+encodeURIComponent(slug??'')+'?track=false'),retry:false})
  useTrackRecent(query.data)
  if(query.isLoading)return <div className="shell section"><Loading/></div>
  if(!query.data)return <Empty title="PRODUCT UNAVAILABLE" body={errorText(query.error)}/>
  return <Detail key={query.data.id} product={query.data}/>
}

