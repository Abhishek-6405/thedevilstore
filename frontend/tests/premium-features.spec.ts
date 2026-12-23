import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

const adminConfigured=Boolean(process.env.TEST_ADMIN_EMAIL&&process.env.TEST_ADMIN_PASSWORD)

async function signIn(page:Page,email:string,password:string,admin=false){
  await page.goto(admin?'/admin/login':'/login')
  await page.getByLabel('Email',{exact:true}).fill(email)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await page.getByRole('button',{name:'SIGN IN',exact:true}).click()
  await expect(page).toHaveURL(admin?/\/admin$/:/\/account$/)
}

async function operator(request:APIRequestContext){
  const response=await request.post('/api/auth/login',{data:{email:process.env.TEST_ADMIN_EMAIL,password:process.env.TEST_ADMIN_PASSWORD}})
  expect(response.ok()).toBeTruthy()
  return {Authorization:'Bearer '+(await response.json()).access_token}
}

async function customer(request:APIRequestContext){
  const email='features-'+randomUUID()+'@devilstore.test',password='Devil-'+randomUUID()
  const response=await request.post('/api/auth/register',{data:{name:'Feature Browser QA',email,password}})
  expect(response.status()).toBe(201)
  return {email,password,headers:{Authorization:'Bearer '+(await response.json()).access_token}}
}

test('lookbook admin creation, editorial navigation, publication and removal',async({page,request})=>{
  test.skip(!adminConfigured,'Set local admin credentials for the lookbook management test.')
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('response',response=>{if(response.status()>=500)errors.push(response.status()+' '+response.url())})
  const headers=await operator(request)
  const catalogue=(await (await request.get('/api/products?limit=2')).json()).items
  const slug='browser-look-'+randomUUID(),title='Browser Editorial '+slug.slice(-6)
  await signIn(page,process.env.TEST_ADMIN_EMAIL!,process.env.TEST_ADMIN_PASSWORD!,true)
  await page.getByRole('link',{name:'Lookbooks',exact:true}).click()
  await page.getByRole('link',{name:'CREATE LOOKBOOK'}).click()
  await page.getByLabel('Title',{exact:true}).fill(title)
  await page.getByLabel('Slug',{exact:true}).fill(slug)
  await page.getByLabel('Display order').fill('0')
  await page.getByLabel('Description',{exact:true}).fill('Editorial layers with two matching pieces.')
  await page.getByLabel('Cover image URL').fill('/images/hero.webp')
  for(const product of catalogue){
    await page.getByLabel('Find catalogue products').fill(product.name)
    await page.getByLabel('Add catalogue product').selectOption(String(product.id))
  }
  await page.getByRole('button',{name:'Move '+catalogue[1].name+' up'}).click()
  const saved=page.waitForResponse(response=>response.url().endsWith('/api/admin/lookbooks')&&response.request().method()==='POST')
  await page.getByRole('button',{name:'SAVE LOOKBOOK'}).click()
  const created=await saved
  expect(created.status()).toBe(201)
  const item=await created.json()
  try{
    await expect(page.getByRole('row').filter({hasText:title})).toContainText('Draft')
    expect((await request.get('/api/lookbooks/'+slug)).status()).toBe(404)
    await page.getByRole('link',{name:'Edit '+title}).click()
    await page.getByLabel('Published',{exact:true}).check()
    await page.getByRole('button',{name:'SAVE LOOKBOOK'}).click()
    await expect(page.getByRole('row').filter({hasText:title})).toContainText('Published')
    await page.goto('/lookbook')
    await expect(page.getByRole('heading',{name:'LOOKBOOK',exact:true})).toBeVisible()
    const entry=page.locator('article').filter({has:page.getByRole('heading',{name:title})})
    await entry.getByRole('link',{name:'SHOP THIS LOOK'}).click()
    await expect(page).toHaveURL(new RegExp('/lookbook/'+slug+'#shop-the-look'))
    const cards=page.locator('.product-card')
    await expect(cards.first()).toContainText(catalogue[1].name)
    await expect(cards).toHaveCount(2)
    await expect.poll(()=>page.locator('.lookbook-hero img').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    for(const width of [375,768,1440]){
      await page.setViewportSize({width,height:900})
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    await cards.first().getByRole('link',{name:catalogue[1].name,exact:true}).first().click()
    await expect(page).toHaveURL(new RegExp('/product/'+catalogue[1].slug))
    await page.goto('/admin/lookbooks/'+item.id+'/edit')
    await page.getByLabel('Published',{exact:true}).uncheck()
    await page.getByRole('button',{name:'SAVE LOOKBOOK'}).click()
    await expect(page.getByRole('row').filter({hasText:title})).toContainText('Draft')
    page.once('dialog',dialog=>dialog.accept())
    await page.getByRole('button',{name:'Delete '+title}).click()
    await expect(page.getByRole('row').filter({hasText:title})).toHaveCount(0)
    expect(errors).toEqual([])
  }finally{
    const response=await request.delete('/api/admin/lookbooks/'+item.id,{headers})
    expect([204,404]).toContain(response.status())
  }
})

test('guest history survives refresh and merges into a second signed-in session',async({page,request,browser})=>{
  const catalogue=(await (await request.get('/api/products?limit=3')).json()).items
  const [past,first,second]=catalogue
  const account=await customer(request)
  const stored=await request.post('/api/account/recently-viewed',{headers:account.headers,
    data:{views:[{product_id:past.id,viewed_at:new Date(Date.now()-3600_000).toISOString()}]}})
  expect(stored.ok()).toBeTruthy()
  await page.goto('/recently-viewed')
  await expect(page.getByRole('heading',{name:'NO RECENT VIEWS'})).toBeVisible()
  for(const product of [first,second,first]){
    await page.goto('/product/'+product.slug)
    await expect(page.getByRole('heading',{name:product.name,exact:true})).toBeVisible()
  }
  await page.goto('/recently-viewed')
  await page.reload()
  const cards=page.locator('.product-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText(first.name)
  await expect(cards.nth(1)).toContainText(second.name)
  await expect(cards.first()).toContainText('In stock')
  await signIn(page,account.email,account.password)
  await expect.poll(async()=>{
    const response=await request.get('/api/account/recently-viewed',{headers:account.headers})
    return (await response.json()).map((entry:{product_id:number})=>entry.product_id)
  }).toEqual([first.id,second.id,past.id])
  const context=await browser.newContext({baseURL:new URL(page.url()).origin,reducedMotion:'reduce'})
  try{
    const other=await context.newPage()
    await signIn(other,account.email,account.password)
    await other.goto('/recently-viewed')
    await expect(other.locator('.product-card')).toHaveCount(3)
    await expect(other.locator('.product-card').first()).toContainText(first.name)
  }finally{await context.close()}
})

test('sold-out size supports guest and signed-in subscriptions and admin queue filtering',async({page,request})=>{
  test.setTimeout(60_000)
  test.skip(!adminConfigured,'Set local admin credentials to manage a test inventory variant.')
  const headers=await operator(request),account=await customer(request)
  const metadata=await (await request.get('/api/admin/metadata',{headers})).json()
  const code=randomUUID().slice(0,8),slug='browser-restock-'+code
  const label='Browser Stock QA '+code,email='restock-'+code+'@example.com'
  const payload={name:label,sku:'QA-STOCK-'+code,slug,description:'An inventory verification item.',
    category_id:metadata.categories[0].id,collection_id:metadata.collections[0].id,audience:'unisex',
    price:1000,images:['/images/product-4.webp'],
    variants:metadata.sizes.slice(0,2).map((size:{id:number},index:number)=>({
      sku:'QA-STOCK-'+code+'-'+index,size_id:size.id,color_id:metadata.colors[0].id,stock:index===0?0:5
    }))}
  const created=await request.post('/api/admin/products',{headers,data:payload})
  expect(created.ok()).toBeTruthy()
  const identifier=(await created.json()).id
  try{
    const item=await (await request.get('/api/products/'+slug)).json()
    const variant=item.variants.find((entry:{stock:number})=>entry.stock===0)
    await page.setViewportSize({width:375,height:830})
    await page.goto('/product/'+slug)
    await page.getByRole('button',{name:variant.size+', sold out',exact:true}).click()
    await expect(page.getByRole('button',{name:'ADD TO BAG'})).toBeDisabled()
    await page.getByRole('button',{name:'NOTIFY ME WHEN AVAILABLE'}).click()
    await page.locator('main').getByLabel('Email address',{exact:true}).fill(email)
    await page.getByRole('button',{name:'SUBSCRIBE',exact:true}).click()
    await expect(page.locator('main').getByRole('status')).toContainText('You’re on the list.')
    await signIn(page,account.email,account.password)
    await page.goto('/product/'+slug+'?variant='+variant.id)
    await page.getByRole('button',{name:'NOTIFY ME WHEN AVAILABLE'}).click()
    await expect(page.locator('main').getByLabel('Email address',{exact:true})).toHaveValue(account.email)
    await page.getByRole('button',{name:'SUBSCRIBE',exact:true}).click()
    await expect(page.locator('main').getByRole('status')).toContainText('You’re on the list.')
    const adjustment=await request.patch('/api/admin/inventory/'+variant.id,{headers,data:{delta:1,reason:'Browser QA restock'}})
    expect(adjustment.ok()).toBeTruthy()

    await page.setViewportSize({width:1440,height:920})
    await signIn(page,process.env.TEST_ADMIN_EMAIL!,process.env.TEST_ADMIN_PASSWORD!,true)
    await page.getByRole('link',{name:'Back-in-stock',exact:true}).click()
    await page.getByLabel('Search subscriptions').fill(email)
    await page.getByRole('combobox',{name:'Product',exact:true}).selectOption(String(identifier),{timeout:5000})
    await page.getByRole('combobox',{name:'Size',exact:true}).selectOption(String(variant.size_id),{timeout:5000})
    const status=page.getByRole('combobox',{name:'Notification status',exact:true})
    await status.selectOption('queued')
    const row=page.getByRole('row').filter({hasText:email})
    await expect(row).toContainText('Queued for delivery')
    page.once('dialog',dialog=>dialog.accept())
    await row.getByRole('button',{name:'Mark as sent'}).click()
    await status.selectOption('sent')
    await expect(row).toContainText('Manual')
  }finally{
    await request.delete('/api/admin/products/'+identifier,{headers})
  }
})

