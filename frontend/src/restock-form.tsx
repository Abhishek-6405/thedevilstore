import { useId, useState } from 'react'
import { Bell } from 'lucide-react'
import { api, errorText, type Product, type Variant, useUser } from './data'
import { StatusMessage } from './ui'

export default function RestockForm({product,variant}:{product:Product;variant:Variant}){
  const user=useUser(state=>state.user)
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState('')
  const id=useId()
  return <div className="restock-form form-stack feedback-enter">
    {done?<p role="status">You’re on the list. We’ll email you when {variant.size} / {variant.color} is available.</p>:<>
      <button className="btn outline" type="button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>
        <Bell size={16}/> NOTIFY ME WHEN AVAILABLE
      </button>
      <form id={id} hidden={!open} className={open?'form-stack feedback-enter':undefined} onSubmit={async event=>{
        event.preventDefault();setError('');setBusy(true)
        const email=new FormData(event.currentTarget).get('email')
        try{
          await api('/products/'+product.id+'/variants/'+variant.id+'/restock-subscriptions','POST',{email})
          setDone(true)
        }catch(error){setError(errorText(error))}
        finally{setBusy(false)}
      }}>
        <p>Get an email when {variant.size} / {variant.color} is back in stock.</p>
        <label>Email address<input name="email" type="email" autoComplete="email" defaultValue={user?.email??''} maxLength={254} required/></label>
        <StatusMessage error={error}/>
        <button className="btn light" disabled={busy}>{busy?'SUBSCRIBING…':'SUBSCRIBE'}</button>
      </form>
    </>}
  </div>
}

