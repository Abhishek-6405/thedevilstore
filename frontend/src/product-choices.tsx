import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUpRight, Heart } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { type Product, useShop } from './data'
import { Overlay, Price, StatusMessage } from './ui'
import { SizeTable } from './size-table'
import { beat, easeOut, tap, ValueFeedback } from './motion-system'
import RestockForm from './restock-form'

export function ProductChoices({product,quick=false,initialVariantId}:{product:Product;quick?:boolean;initialVariantId?:number}){
  const navigate=useNavigate()
  const reduced=useReducedMotion()
  const colors=[...new Map(product.variants.map(v=>[v.color,v])).values()]
  const initialVariant=product.variants.find(variant=>variant.id===initialVariantId)
  const [color,setColor]=useState(initialVariant?.color??product.variants.find(v=>v.stock>0)?.color??colors[0]?.color??'')
  const [size,setSize]=useState(initialVariant?.size??(product.variants.length===1?product.variants[0].size:''))
  const [quantity,setQuantity]=useState(1),[message,setMessage]=useState(''),[guide,setGuide]=useState(false)
  const add=useShop(s=>s.add),toggle=useShop(s=>s.toggle),saved=useShop(s=>s.wishes.includes(product.id))
  const options=product.variants.filter(v=>v.color===color)
  const selected=options.find(v=>v.size===size)
  const stock=selected?.stock??0
  const anyStock=product.variants.some(v=>v.stock>0)
  const unavailable=!!selected&&stock===0
  const submit=(buy:boolean)=>{
    if(!selected){setMessage('Select a size to continue.');return}
    if(add(product,selected,quantity)&&buy){useShop.setState({cartOpen:false});navigate('/checkout')}
  }
  return <div className="choices">
    <Price product={product}/>
    <div className="choice-row"><div>COLOUR <span>{color}</span></div><div className="options">{colors.map(v=><button key={v.color} aria-pressed={v.color===color} aria-label={v.color} className={'color-option '+(v.color===color?'chosen':'')} style={{background:v.hex}} onClick={()=>{setColor(v.color);setSize('');setQuantity(1);setMessage('')}}/>)}</div></div>
    <div className="choice-row"><div>SIZE {!quick&&<button className="plain-link" onClick={()=>setGuide(true)}>Size guide</button>}</div><div className="options">{options.map(v=><button key={v.id} title={!v.stock?'Sold out • restock notifications available':undefined} className={'size '+(v.size===size?'chosen ':'')+(!v.stock?'size-unavailable':'')} aria-label={v.stock?v.size:v.size+', sold out'} aria-pressed={v.size===size} onClick={()=>{setSize(v.size);setQuantity(1);setMessage('')}}>{v.size}</button>)}</div></div>
    <div className="choice-row stock-row"><div className="quantity"><button type="button" aria-label="Decrease quantity" disabled={quantity<=1} onClick={()=>setQuantity(quantity-1)}>−</button><ValueFeedback>{quantity}</ValueFeedback><button type="button" aria-label="Increase quantity" disabled={!selected||quantity>=Math.min(stock,10)} onClick={()=>setQuantity(quantity+1)}>+</button></div><span>{selected?stock>0?stock<5?'Only '+stock+' left':'In stock':'Sold out':anyStock?'Select your size':'Sold out'}</span></div>
    {message&&<StatusMessage error={message}/>}
    {selected&&unavailable&&<RestockForm key={selected.id} product={product} variant={selected}/>}
    <div className={'add-row '+(!quick?'mobile-sticky':'')}><button className="btn light" disabled={!anyStock||unavailable} onClick={()=>submit(false)}>ADD TO BAG <ArrowUpRight size={17}/></button><motion.button whileTap={tap} className="icon" aria-label={saved?'Remove from wishlist':'Save to wishlist'} aria-pressed={saved} onClick={()=>toggle(product.id)}><motion.span initial={false} animate={saved&&!reduced?beat:{scale:1}} transition={{duration:.35,ease:easeOut}}><Heart size={20} fill={saved?'currentColor':'none'}/></motion.span></motion.button></div>
    {!quick&&<button className="btn outline buy" onClick={()=>submit(true)} disabled={!anyStock||unavailable}>BUY NOW <ArrowUpRight size={17}/></button>}
    <Overlay open={guide} close={()=>setGuide(false)} title="SIZE GUIDE"><SizeTable/></Overlay>
  </div>
}
