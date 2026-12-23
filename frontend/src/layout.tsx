import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowRight, ArrowUp, ArrowUpRight, ChevronDown, Heart, Menu, Search, ShoppingBag, UserRound, X } from 'lucide-react'
import { api, inr, price, useShop, useUser } from './data'
import { Brand, Empty, Overlay, Photo, photoSizes } from './ui'
import { Newsletter, useStorefront } from './home'
import { ProductChoices } from './product-choices'
import { beat, duration, easeOut, fadeIn, riseIn, tap, ValueFeedback } from './motion-system'

const nav=[['SHOP','/shop'],['MEN','/men'],['WOMEN','/women'],['UNISEX','/unisex'],['NEW ARRIVALS','/new-arrivals'],['COLLECTIONS','/collections']]
export const supportLinks=[['Contact','/contact'],['FAQ','/faq'],['Size guide','/size-guide'],['Shipping','/shipping'],['Returns','/returns'],['Privacy','/privacy'],['Terms','/terms']]
const defaultAnnouncements=['FREE SHIPPING ON ORDERS ABOVE ₹1,999','NEW DROP AVAILABLE NOW']

export default function Layout(){
  const {data}=useStorefront()
  const lines=data?.store.announcements?.length?data.store.announcements:defaultAnnouncements
  const [line,setLine]=useState(0)
  const [search,setSearch]=useState(false),[mobile,setMobile]=useState(false),[mega,setMega]=useState(false),[top,setTop]=useState(false)
  const [query,setQuery]=useState('')
  const [scrolled,setScrolled]=useState(false)
  const reduced=useReducedMotion()
  const location=useLocation(),navigate=useNavigate(),user=useUser(s=>s.user)
  const bag=useShop(s=>s.bag),wishes=useShop(s=>s.wishes),cartOpen=useShop(s=>s.cartOpen),quick=useShop(s=>s.quick),notice=useShop(s=>s.notice)
  const count=bag.reduce((n,item)=>n+item.quantity,0)
  useEffect(()=>{const timer=setInterval(()=>setLine(i=>(i+1)%lines.length),4800);return ()=>clearInterval(timer)},[lines.length])
  useEffect(()=>{setSearch(false);setMobile(false);setMega(false);useShop.setState({cartOpen:false,quick:null});if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();else window.scrollTo(0,0)},[location.pathname,location.hash])
  useEffect(()=>{
    const handle=()=>{setTop(window.scrollY>550);setScrolled(window.scrollY>30)}
    handle()
    window.addEventListener('scroll',handle,{passive:true})
    return ()=>window.removeEventListener('scroll',handle)
  },[])
  const overlayTiming={duration:reduced?0:duration.overlay,ease:easeOut}
  const social=Object.entries(data?.store.social??{})
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <div className="announcement"><AnimatePresence mode="wait"><motion.span key={lines[line]} initial={reduced?false:{opacity:0,y:4}} animate={riseIn} exit={{opacity:0,y:-4}} transition={{duration:reduced?0:duration.feedback,ease:easeOut}}>{lines[line%lines.length]}</motion.span></AnimatePresence></div>
    <header className={'header'+(scrolled?' header-scrolled':'')}><div className="shell header-inner">
      <button className="icon mobile-menu" aria-label="Open navigation" onClick={()=>setMobile(true)}><Menu size={22}/></button>
      <Brand/>
      <nav className="desktop-nav" aria-label="Main navigation" onMouseLeave={()=>setMega(false)}>{nav.map(([label,path])=><div key={path} onMouseEnter={()=>setMega(path==='/shop'||path==='/collections')}><Link className={location.pathname===path?'active':''} to={path}>{label}</Link>{path==='/shop'&&<button className="mega-toggle" aria-label="Browse shop menu" aria-expanded={mega} onClick={()=>setMega(!mega)}><ChevronDown size={12}/></button>}</div>)}
        <AnimatePresence>{mega&&<motion.div className="mega" initial={reduced?false:{opacity:0,y:-8}} animate={riseIn} exit={{opacity:0,y:-8}} transition={overlayTiming}><div className="shell mega-inner"><div><b>SHOP THE STORE</b>{[...nav,['BEST SELLERS','/best-sellers'],['TRENDING','/trending'],['LOOKBOOK','/lookbook'],['RECENTLY VIEWED','/recently-viewed']].map(([text,url])=><Link key={url} to={url}>{text}</Link>)}</div><Link className="mega-preview" to="/collections/after-dark"><Photo sizes={photoSizes.category} src="/images/men.webp"/><span>AFTER DARK <ArrowUpRight size={16}/></span></Link><Link className="mega-preview" to="/collections/utility-division"><Photo sizes={photoSizes.category} src="/images/unisex.webp"/><span>UTILITY DIVISION <ArrowUpRight size={16}/></span></Link></div></motion.div>}</AnimatePresence>
      </nav>
      <div className="nav-actions">
        <button className="icon" aria-label="Search" onClick={()=>setSearch(true)}><Search size={20}/></button>
        <Link className="icon account-icon" aria-label="Account" to={user?'/account':'/login'}><UserRound size={20}/></Link>
        <Link className="icon count-icon wish-icon" aria-label={'Wishlist '+wishes.length} to="/wishlist"><AnimatePresence initial={false}><motion.div key={wishes.length} initial={{scale:1}} animate={reduced?{scale:1}:beat} transition={{duration:.34,ease:easeOut}}><Heart size={20}/></motion.div></AnimatePresence>{wishes.length>0&&<span>{wishes.length}</span>}</Link>
        <motion.button whileTap={tap} className="icon count-icon" aria-label={'Shopping bag '+count} onClick={()=>useShop.setState({cartOpen:true})}><AnimatePresence initial={false}><motion.div key={count} initial={{scale:1}} animate={reduced?{scale:1}:beat} transition={{duration:.34,ease:easeOut}}><ShoppingBag size={20}/></motion.div></AnimatePresence><span>{count}</span></motion.button>
      </div>
    </div></header>
    <motion.main id="main" key={location.pathname} initial={reduced?false:{opacity:.72}} animate={fadeIn} transition={overlayTiming}><Outlet/></motion.main>
    <footer className="footer"><div className="shell footer-grid"><div><Brand/><p>Independent streetwear.<br/>Dress like you mean it.</p>{social.length>0&&<div className="social">{social.map(([name,url])=><a key={name} href={url} rel="noreferrer" target="_blank">{name} <ArrowUpRight size={13}/></a>)}</div>}</div><div><h3>SHOP</h3>{nav.slice(1).map(([label,path])=><Link key={path} to={path}>{label.toLowerCase()}</Link>)}<Link to="/lookbook">Lookbook</Link><Link to="/recently-viewed">Recently viewed</Link></div><div><h3>SUPPORT</h3>{supportLinks.map(([label,path])=><Link key={path} to={path}>{label}</Link>)}</div><div><h3>THE DEVIL LIST</h3><Newsletter compact/><Link className="footer-about" to="/about">Our story <ArrowUpRight size={13}/></Link></div></div>
    <div className="shell footer-bottom"><span>© {new Date().getFullYear()} THE DEVIL STORE</span><span>INDIA · INR</span><div><span>COD</span>{data?.online_payment&&<><span>UPI</span><span>VISA</span><span>MASTERCARD</span></>}</div></div></footer>
    <Overlay open={mobile} close={()=>setMobile(false)} title="MENU" drawer><div className="mobile-links">{[...nav,['TRENDING','/trending'],['BEST SELLERS','/best-sellers'],['LOOKBOOK','/lookbook'],['RECENTLY VIEWED','/recently-viewed'],['WISHLIST','/wishlist'],['ACCOUNT',user?'/account':'/login']].map(([label,path])=><Link key={path} to={path} onClick={()=>setMobile(false)}>{label}<ArrowUpRight size={19}/></Link>)}</div></Overlay>
    <Overlay open={search} close={()=>setSearch(false)} title="SEARCH THE STORE"><form className="search-overlay" onSubmit={e=>{e.preventDefault();setSearch(false);navigate('/search?q='+encodeURIComponent(query.trim()))}}><input type="search" aria-label="Search products" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search tees, cargo, jackets…"/><button className="btn light" aria-label="Submit search"><ArrowRight/></button></form><div className="search-links">{['Hoodie','Cargo','Jacket'].map(word=><Link className="chip" key={word} to={'/search?q='+word} onClick={()=>setSearch(false)}>{word}</Link>)}</div></Overlay>
    <Overlay open={cartOpen} close={()=>useShop.setState({cartOpen:false})} title={'YOUR BAG ('+count+')'} drawer>
      {bag.length?<><BagLines/><div className="drawer-total"><div><span>Subtotal</span><b><ValueFeedback>{inr(bag.reduce((total,item)=>total+price(item.product)*item.quantity,0))}</ValueFeedback></b></div><Link className="btn light" to="/cart" onClick={()=>useShop.setState({cartOpen:false})}>VIEW BAG <ArrowUpRight size={17}/></Link><Link className="btn red" to="/checkout" onClick={()=>useShop.setState({cartOpen:false})}>CHECKOUT <ArrowUpRight size={17}/></Link></div></>:<Empty title="YOUR BAG IS EMPTY" body="Explore the latest collection."/>}
    </Overlay>
    <Overlay open={!!quick} close={()=>useShop.setState({quick:null})} title={quick?.name??'Quick view'}>{quick&&<div className="quick-view"><Photo sizes={photoSizes.dialog} src={quick.images[0]?.url} alt={quick.name}/><div><ProductChoices key={quick.id} product={quick} quick/><Link className="text-link" to={'/product/'+quick.slug}>FULL PRODUCT DETAILS <ArrowUpRight size={16}/></Link></div></div>}</Overlay>
    <AnimatePresence>{notice&&<motion.div className="toast" role="status" initial={reduced?false:{opacity:0,y:12}} animate={riseIn} exit={{opacity:0,y:10}} transition={overlayTiming}>{notice}<button className="icon" aria-label="Dismiss notification" onClick={()=>useShop.setState({notice:''})}><X size={16}/></button></motion.div>}</AnimatePresence>
    {top&&<button className="icon scroll-top" aria-label="Back to top" onClick={()=>window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}><ArrowUp size={19}/></button>}
  </>
}

export function BagLines(){
  const bag=useShop(s=>s.bag),quantity=useShop(s=>s.quantity),changeVariant=useShop(s=>s.changeVariant)
  const reduced=useReducedMotion()
  return <div className="bag-lines"><AnimatePresence mode="popLayout">{bag.map(item=>{
    const p=item.product,v=p.variants.find(v=>v.id===item.variant_id)
    return <motion.article className="bag-line" key={item.variant_id} layout={reduced?false:'position'}
      initial={reduced?false:{opacity:0,y:8}} animate={riseIn} exit={reduced?undefined:{opacity:0,x:10}}
      transition={{duration:duration.overlay,ease:easeOut}}><Link to={'/product/'+p.slug}><Photo sizes="70px" src={p.images[0]?.url} alt={p.name}/></Link><div><Link className="bag-name" to={'/product/'+p.slug}>{p.name}</Link>
      {p.variants.length>1?<select className="bag-variant" aria-label={'Size and colour for '+p.name} value={item.variant_id} onChange={e=>changeVariant(item.variant_id,Number(e.target.value))}>
        {p.variants.map(option=><option key={option.id} value={option.id} disabled={option.stock<item.quantity&&option.id!==item.variant_id}>{option.color} / {option.size}{option.stock===0?' · Sold out':''}</option>)}
      </select>:<p>{v?.color} / {v?.size}</p>}
      <div className="quantity"><button type="button" aria-label={'Decrease '+p.name} disabled={item.quantity<=1} onClick={()=>quantity(item.variant_id,item.quantity-1)}>−</button><ValueFeedback>{item.quantity}</ValueFeedback><button type="button" aria-label={'Increase '+p.name} disabled={item.quantity>=Math.min(v?.stock??10,10)} onClick={()=>quantity(item.variant_id,item.quantity+1)}>+</button></div><button className="plain-link" onClick={()=>quantity(item.variant_id,0)}>Remove</button></div><b><ValueFeedback>{inr(price(p)*item.quantity)}</ValueFeedback></b></motion.article>
  })}</AnimatePresence></div>
}

