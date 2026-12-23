import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { api, errorText } from './data'
import { useStorefront } from './home'
import { Meta, StatusMessage } from './ui'

import { SUPPORT } from './support-content'
import { SizeTable } from './size-table'

const questions=[
  ['Where do you deliver?','We deliver within India. Enter a six-digit PIN code on a product page for an estimated date range.'],
  ['How do I track an order?','Sign in and open My Orders. The order page shows the latest fulfilment status. For guest orders, contact support with your order reference.'],
  ['Which payment methods can I use?','Available methods appear at checkout. Cash on delivery is available when enabled for the store. Online payment uses Razorpay.'],
  ['Can I change or cancel an order?','Contact support with your reference as soon as possible. Changes depend on the order’s fulfilment status.'],
  ['How do your clothes fit?','Check the product description and size guide. Oversized pieces have extra ease built into the cut.'],
  ['How can I return an item?','Contact support within seven days of delivery. See the return policy for eligibility and next steps.'],
]
export function Support(){
  const slug=useLocation().pathname.slice(1),{data}=useStorefront()
  const custom=data?.content[slug]
  const page=custom??SUPPORT[slug]
  return <><Meta title={page.title} description={page.body.slice(0,150)}/><div className="page-hero"><div className="shell"><div className="eyebrow">THE DEVIL STORE</div><h1>{page.title}</h1></div></div><section className="shell section prose-page">
    {page.body.split('\n\n').filter(Boolean).map(paragraph=><p key={paragraph}>{paragraph}</p>)}
    {slug==='faq'&&!custom&&<div className="accordion">{questions.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>}
    {slug==='size-guide'&&<SizeTable/>}
    <Link className="text-link" to="/contact">CONTACT SUPPORT <ArrowUpRight size={16}/></Link>
  </section></>
}
export function Contact(){
  const {data}=useStorefront()
  const [result,setResult]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  return <><Meta title="Contact us"/><div className="page-hero"><div className="shell"><div className="eyebrow">CUSTOMER SUPPORT</div><h1>CONTACT US</h1><p>Need a hand with sizing, an order or a return?</p></div></div><section className="shell section form-page"><form className="form-stack" onSubmit={async e=>{
    e.preventDefault();setError('');setBusy(true);const form=e.currentTarget
    try{await api('/contact','POST',Object.fromEntries(new FormData(form)));setResult('Your message has been received.');form.reset()}
    catch(error){setError(errorText(error))}
    finally{setBusy(false)}
  }}><label>Name<input name="name" required minLength={2} maxLength={120}/></label><label>Email<input name="email" type="email" required maxLength={254}/></label><label>Message<textarea name="message" required minLength={10} maxLength={4000}/></label><StatusMessage error={error}/>{result&&<p role="status">{result}</p>}<button className="btn light" disabled={busy}>SEND MESSAGE <ArrowUpRight size={17}/></button></form>
  <div><h2>ORDER SUPPORT</h2><p>Include your order reference so we can find your order.</p>{data?.store.email&&<a className="text-link" href={'mailto:'+data.store.email}>{data.store.email}</a>}<p><Link to="/faq">Frequently asked questions</Link></p></div></section></>
}

