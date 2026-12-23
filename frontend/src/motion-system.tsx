import { useEffect, useRef, type ReactNode } from 'react'
import { animate, useInView, useReducedMotion } from 'motion/react'

export const easeOut = [.22, 1, .36, 1] as const
export const duration = { feedback: .2, overlay: .32, reveal: .54, campaign: 1.35 } as const
export const revealViewport = { once: true, amount: .12 } as const
export const fadeIn = { opacity: 1 }
export const riseIn = { opacity: 1, y: 0 }
export const tap = { scale: .96 }
export const beat = { scale: [1, 1.18, .95, 1] }

export function ValueFeedback({children}:{children:ReactNode}){
  return <span className="value-feedback"><span key={String(children)}>{children}</span></span>
}

const formatNumber = new Intl.NumberFormat('en-IN')
const formatCurrency = (value:number)=>new Intl.NumberFormat('en-IN',{
  style:'currency',currency:'INR',maximumFractionDigits:Number(value)%1===0?0:2,
}).format(value)

export function MetricValue({value,currency=false}:{value:number;currency?:boolean}){
  const node=useRef<HTMLSpanElement>(null)
  const previous=useRef<number|null>(null)
  const onscreen=useInView(node,{once:true})
  const reduce=useReducedMotion()
  const final=currency?formatCurrency(value):formatNumber.format(value)
  useEffect(()=>{
    if(!onscreen||!node.current)return
    const element=node.current, from=previous.current??0
    if(reduce||from===value||!Number.isFinite(value)){
      previous.current=value
      element.textContent=final
      return
    }
    let last=''
    const controls=animate(from,value,{duration:.64,ease:easeOut,onUpdate(current){
      previous.current=current
      const rounded=Math.round(current)
      const text=currency?'₹'+formatNumber.format(rounded):formatNumber.format(rounded)
      if(text!==last){element.textContent=text;last=text}
    },onComplete(){
      previous.current=value
      element.textContent=final
    }})
    return ()=>controls.stop()
  },[onscreen,reduce,value,currency,final])
  return <span className="metric-value"><span className="sr-only">{final}</span><span className="metric-value-width" aria-hidden="true">{final}</span><span className="metric-value-display" ref={node} aria-hidden="true">{final}</span></span>
}

