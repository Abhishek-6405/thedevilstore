import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test('editorial home, catalogue filters, search, wishlist and guest COD',async({page,request})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('response',response=>{if(response.status()>=500)errors.push(response.status()+' '+response.url())})
  await page.goto('/')
  await expect(page.getByRole('heading',{level:1})).toContainText('NOT MADE')
  await expect(page.getByRole('heading',{name:'SHOP BY CATEGORY'})).toBeVisible()
  await page.screenshot({path:'../.run/home-desktop.png',animations:'disabled'})
  await page.getByRole('button',{name:'Search',exact:true}).click()
  await page.getByRole('searchbox',{name:'Search products',exact:true}).fill('cargo')
  await page.getByRole('button',{name:'Submit search'}).click()
  await expect(page.getByRole('link',{name:'Riot Utility Cargo',exact:true}).first()).toBeVisible()
  await page.getByRole('combobox',{name:'Sort products'}).selectOption('low')
  await page.getByRole('link',{name:'Riot Utility Cargo',exact:true}).first().click()
  await expect(page.getByRole('heading',{name:'Riot Utility Cargo'})).toBeVisible()
  await page.getByRole('button',{name:'Save to wishlist',exact:true}).click()
  await page.getByRole('link',{name:'Wishlist 1',exact:true}).click()
  await expect(page.getByRole('heading',{name:'WISHLIST',exact:true})).toBeVisible()
  await page.getByRole('link',{name:'Riot Utility Cargo',exact:true}).first().click()
  await page.getByRole('button',{name:'M',exact:true}).click()
  await page.getByRole('button',{name:'ADD TO BAG',exact:true}).click()
  await expect(page.getByRole('dialog')).toContainText('YOUR BAG (1)')
  await page.getByRole('link',{name:'VIEW BAG'}).click()
  await page.getByLabel('PROMO CODE').fill('DEVIL10')
  await page.getByRole('button',{name:'APPLY',exact:true}).click()
  await expect(page.getByRole('button',{name:'Remove DEVIL10'})).toBeVisible()
  await page.getByRole('link',{name:'CHECKOUT',exact:true}).click()
  await page.getByRole('button',{name:'CONTINUE',exact:true}).click()
  await expect(page.getByText('Enter a valid email address.')).toBeVisible()
  await page.locator('main').getByLabel('Email address').fill('browser-'+randomUUID()+'@devilstore.test')
  await page.getByRole('button',{name:'CONTINUE',exact:true}).click()
  await page.getByLabel('Full name').fill('Browser Shopper')
  await page.getByLabel('Mobile number').fill('9876543210')
  await page.getByLabel('Street address',{exact:true}).fill('120 Example Street')
  await page.getByLabel('City',{exact:true}).fill('Mumbai')
  await page.getByLabel('State or union territory').selectOption('Maharashtra')
  await page.getByLabel('PIN code').fill('400001')
  for(let step=0;step<3;step++)await page.getByRole('button',{name:'CONTINUE',exact:true}).click()
  await page.getByRole('button',{name:'PLACE ORDER'}).click()
  await expect(page.getByRole('heading',{name:'ORDER CONFIRMED',exact:true})).toBeVisible()
  const reference=new URL(page.url()).pathname.split('/').at(-1)
  try{
    await expect(page.getByText('Cash due on delivery')).toBeVisible()
    expect(errors).toEqual([])
  }finally{
    const email=process.env.TEST_ADMIN_EMAIL,password=process.env.TEST_ADMIN_PASSWORD
    if(email&&password&&reference){
      const response=await request.post('/api/auth/login',{data:{email,password}})
      expect(response.ok()).toBeTruthy()
      const {access_token}=await response.json()
      const cancellation=await request.patch('/api/admin/orders/'+reference,{
        data:{status:'cancelled'},headers:{Authorization:'Bearer '+access_token}
      })
      expect(cancellation.ok()).toBeTruthy()
    }
  }
})
test('responsive screens and navigation',async({page})=>{
  for(const width of [320,375,430,768,1440]){
    await page.setViewportSize({width,height:820})
    await page.goto('/')
    await expect(page.getByRole('heading',{level:1})).toBeVisible()
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if(width===375)await page.screenshot({path:'../.run/home-mobile.png',animations:'disabled'})
  }
  await page.setViewportSize({width:375,height:820})
  await page.getByRole('button',{name:'Open navigation'}).click()
  await page.getByRole('dialog').getByRole('link',{name:'WOMEN',exact:true}).click()
  await page.getByRole('button',{name:'FILTERS',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'PRODUCT FILTERS'})).toBeVisible()
  await page.getByRole('dialog').getByLabel('In stock only').click()
  await expect(page.getByRole('dialog').getByLabel('In stock only')).toBeChecked()
  await page.getByRole('button',{name:'SHOW PRODUCTS'}).click()
  await expect(page.getByRole('button',{name:'In stock',exact:true})).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})
test('customer registration and protected admin overview',async({page})=>{
  await page.goto('/register')
  await page.getByLabel('Full name').fill('Browser Account')
  await page.getByLabel('Email',{exact:true}).fill('browser-'+randomUUID()+'@devilstore.test')
  await page.getByLabel('Password',{exact:true}).fill('Secure-'+randomUUID())
  await page.getByRole('button',{name:'CREATE ACCOUNT'}).click()
  await expect(page.getByRole('heading',{name:'MY ACCOUNT'})).toBeVisible()
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/admin\/login$/)
  if(process.env.TEST_ADMIN_EMAIL&&process.env.TEST_ADMIN_PASSWORD){
    await page.getByLabel('Email',{exact:true}).fill(process.env.TEST_ADMIN_EMAIL)
    await page.getByLabel('Password',{exact:true}).fill(process.env.TEST_ADMIN_PASSWORD)
    await page.getByRole('button',{name:'SIGN IN'}).click()
    await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible()
    await page.getByRole('link',{name:'Products',exact:true}).click()
    await expect(page.getByRole('link',{name:'ADD PRODUCT'})).toBeVisible()
  }
})
test('public routes resolve',async({page})=>{
  for(const path of ['/men','/women','/unisex','/new-arrivals','/best-sellers','/trending','/collections','/collections/after-dark','/about','/contact','/faq','/size-guide','/shipping','/returns','/privacy','/terms','/forgot-password','/reset-password','/does-not-exist']){
    await page.goto(path)
    await expect(page.getByRole('heading',{level:1}).first()).toBeVisible()
    await expect(page.getByText('THE STORE COULDN’T LOAD')).toHaveCount(0)
  }
})

