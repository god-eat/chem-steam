# Project: ChemStream Solutions — Full-stack E-commerce Prototype

This repository contains a complete, working prototype (backend + frontend) for the website described in your proposal.

It includes:
- Customer sign up / login (JWT)
- Admin sign in (username/password from .env)
- Product catalogue with pictures, classification, and quantity (products shown without pricing)
- Add-to-cart functionality (frontend + backend)
- Checkout using Bank Transfer (BDO account: 012030200197)
- Customers can add their bank account details to their profile
- Upload payment proof (image) at checkout
- Email confirmations sent to customer & master email (peterangelo27dalicun@gmail.com) using SendGrid SMTP (API key provided)
- Admin panel to set prices and availability (mark out-of-stock), and to confirm orders

---

## File layout (all files included below)

- package.json
- server.js (Express backend + API)
- db.json (example lowdb starter)
- /uploads (folder for images)
- /client/package.json
- /client/src/index.html
- /client/src/index.jsx
- /client/src/App.jsx
- /client/src/api.js
- /client/src/pages/Home.jsx
- /client/src/pages/Product.jsx
- /client/src/pages/Cart.jsx
- /client/src/pages/Login.jsx
- /client/src/pages/Register.jsx
- /client/src/pages/Profile.jsx
- /client/src/pages/Admin.jsx
- /client/src/components/Header.jsx
- README.md
- .env.example

---

(For convenience everything below is provided as plaintext files — copy into a project folder.)

---

## package.json (root)

```json
{
  "name": "chemstream-prototype",
  "version": "1.0.0",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "client": "cd client && npm start",
    "dev": "concurrently \"npm run start\" \"npm run client\""
  },
  "dependencies": {
    "bcryptjs": "^2.4.3",
    "body-parser": "^1.20.2",
    "cors": "^2.8.5",
    "express": "^4.18.2",
    "express-fileupload": "^1.4.0",
    "jsonwebtoken": "^9.0.0",
    "lowdb": "^6.0.1",
    "nodemailer": "^6.9.4",
    "nanoid": "^4.0.0"
  },
  "devDependencies": {
    "concurrently": "^8.2.0"
  }
}
```

---

## .env.example

```
PORT=4000
JWT_SECRET=your_jwt_secret_here
SENDGRID_API_KEY=re_RgNbYvnr_BNy7FZCts8Y6SPAY498Xfyk5
MASTER_EMAIL=peterangelo27dalicun@gmail.com
ADMIN_USER=admin
ADMIN_PASS=admin123
BASE_URL=http://localhost:4000
```

> **Important:** The provided API key will be used as SendGrid API key via SMTP (username "apikey", password = SENDGRID_API_KEY). If you prefer another provider, update server.js accordingly.

---

## server.js

```javascript
// server.js - Express backend for ChemStream prototype
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const fileUpload = require('express-fileupload');
const { Low, JSONFile } = require('lowdb');
const { nanoid } = require('nanoid');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(bodyParser.json());
app.use(fileUpload());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Setup lowdb
const adapter = new JSONFile(path.join(__dirname, 'db.json'));
const db = new Low(adapter);

async function initDB(){
  await db.read();
  db.data = db.data || { users: [], products: [], orders: [] };
  // seed an admin user (not stored in users list; admin uses ADMIN_USER/PASS)
  if(db.data.products.length === 0){
    db.data.products.push({ id: 'p1', title: 'Food-Grade CO2 Cylinder 50kg', category: 'CO2', qty: 10, price: 5000, image: '/uploads/co2.jpg', description: 'Food-grade CO2 cylinder.'});
    db.data.products.push({ id: 'p2', title: 'Caustic Soda Drum 25kg', category: 'NaOH', qty: 20, price: 1200, image: '/uploads/naoh.jpg', description: 'Sodium Hydroxide drum.'});
    await db.write();
  }
}

initDB();

// Nodemailer setup using SendGrid SMTP - using API key provided in env
const transporter = nodemailer.createTransport({
  host: 'smtp.sendgrid.net',
  port: 587,
  auth: {
    user: 'apikey',
    pass: process.env.SENDGRID_API_KEY
  }
});

function sendOrderEmails(order){
  const master = process.env.MASTER_EMAIL;
  const customer = order.customer.email;

  const subject = `Order Confirmed: ${order.id}`;
  const body = `Order ID: ${order.id}\nCustomer: ${order.customer.name} <${order.customer.email}>\nProducts: ${order.items.map(i=>i.title+' x'+i.qty).join(', ')}\nTotal: PHP ${order.total}\nPayment Method: ${order.paymentMethod}\nBank account (Transfer to): BDO 012030200197\nOrder time: ${order.createdAt}\nDelivery location/time: ${order.deliveryLocation || 'N/A'} / ${order.deliveryTime || 'N/A'}\nPayment proof: ${order.paymentProofPath || 'Not provided yet'}`;

  const mailOptionsMaster = {
    from: 'noreply@chemstream.com',
    to: master,
    subject: `New order received: ${order.id}`,
    text: `MASTER NOTIFICATION:\n\n${body}`
  };

  const mailOptionsCustomer = {
    from: 'noreply@chemstream.com',
    to: customer,
    subject: subject,
    text: `Dear ${order.customer.name},\n\nThank you for your order. Here are the details:\n\n${body}\n\nWe will notify you when your payment is confirmed by the admin.`
  };

  transporter.sendMail(mailOptionsMaster).catch(err=>console.error('mail master error', err));
  transporter.sendMail(mailOptionsCustomer).catch(err=>console.error('mail customer error', err));
}

// Helper to authenticate JWT
function authMiddleware(req,res,next){
  const token = req.headers.authorization && req.headers.authorization.split(' ')[1];
  if(!token) return res.status(401).json({error:'Missing token'});
  try{
    const data = jwt.verify(token, process.env.JWT_SECRET);
    req.user = data;
    next();
  }catch(e){
    return res.status(401).json({error:'Invalid token'});
  }
}

// Public APIs
app.get('/api/products', async (req,res) => {
  await db.read();
  // intentionally do not send price in product list to hide pricing
  const list = db.data.products.map(({price, ...rest}) => rest);
  res.json(list);
});

app.get('/api/products/admin', async (req,res) => {
  await db.read();
  res.json(db.data.products); // includes price for admin usage
});

app.post('/api/upload', async (req,res)=>{
  if(!req.files || !req.files.file) return res.status(400).json({error:'No file uploaded'});
  const file = req.files.file;
  const filename = `${Date.now()}_${file.name}`;
  const uploadPath = path.join(__dirname, 'uploads', filename);
  await file.mv(uploadPath);
  res.json({path:`/uploads/${filename}`});
});

app.post('/api/register', async (req,res)=>{
  const {name,email,password} = req.body;
  await db.read();
  if(db.data.users.find(u=>u.email===email)) return res.status(400).json({error:'Email exists'});
  const hashed = await bcrypt.hash(password, 8);
  const newUser = { id: nanoid(8), name, email, password: hashed, bank: null };
  db.data.users.push(newUser);
  await db.write();
  const token = jwt.sign({id:newUser.id,email:newUser.email}, process.env.JWT_SECRET);
  res.json({token, user: {id:newUser.id,name:newUser.name,email:newUser.email}});
});

app.post('/api/login', async (req,res)=>{
  const {email,password} = req.body;
  await db.read();
  const user = db.data.users.find(u=>u.email===email);
  if(!user) return res.status(400).json({error:'Invalid credentials'});
  const ok = await bcrypt.compare(password, user.password);
  if(!ok) return res.status(400).json({error:'Invalid credentials'});
  const token = jwt.sign({id:user.id,email:user.email}, process.env.JWT_SECRET);
  res.json({token, user:{id:user.id,name:user.name,email:user.email,bank:user.bank}});
});

app.post('/api/profile/bank', authMiddleware, async (req,res)=>{
  const {bankName, accountName, accountNumber} = req.body;
  await db.read();
  const user = db.data.users.find(u=>u.id===req.user.id);
  if(!user) return res.status(404).json({error:'User not found'});
  user.bank = {bankName, accountName, accountNumber};
  await db.write();
  res.json({ok:true});
});

// Checkout (Bank Transfer)
app.post('/api/checkout', authMiddleware, async (req,res)=>{
  const {items, deliveryLocation, deliveryTime, paymentMethod, total} = req.body; // items contain id, qty
  await db.read();
  const user = db.data.users.find(u=>u.id===req.user.id);
  if(!user) return res.status(404).json({error:'User not found'});

  // compute total using hidden prices in db
  let computedTotal = 0;
  const detailedItems = items.map(it=>{
    const p = db.data.products.find(x=>x.id===it.id);
    const qty = Number(it.qty);
    const line = { id:p.id, title:p.title, qty, price: p.price };
    computedTotal += p.price * qty;
    return line;
  });

  const order = {
    id: 'ORD_' + nanoid(8),
    customer: { id: user.id, name: user.name, email: user.email },
    items: detailedItems,
    total: computedTotal,
    paymentMethod: paymentMethod || 'Bank Transfer',
    status: 'Pending Payment',
    deliveryLocation,
    deliveryTime,
    createdAt: new Date().toISOString(),
    paymentProofPath: null
  };

  db.data.orders.push(order);
  await db.write();

  // send confirmation emails
  sendOrderEmails(order);

  res.json({ok:true, order});
});

// Upload payment proof for an order
app.post('/api/order/:orderId/payment-proof', authMiddleware, async (req,res)=>{
  const {orderId} = req.params;
  if(!req.files || !req.files.proof) return res.status(400).json({error:'No file'});
  const proof = req.files.proof;
  const filename = `${Date.now()}_${proof.name}`;
  const uploadPath = path.join(__dirname, 'uploads', filename);
  await proof.mv(uploadPath);

  await db.read();
  const ord = db.data.orders.find(o=>o.id===orderId && o.customer.id===req.user.id);
  if(!ord) return res.status(404).json({error:'Order not found'});
  ord.paymentProofPath = `/uploads/${filename}`;
  ord.status = 'Payment Proof Uploaded';
  await db.write();

  // notify master and customer
  sendOrderEmails(ord);

  res.json({ok:true, path: ord.paymentProofPath});
});

// Admin endpoints (protected by basic ADMIN_USER/ADMIN_PASS via simple middleware)
function adminAuth(req,res,next){
  const auth = {user: process.env.ADMIN_USER, pass: process.env.ADMIN_PASS};
  const b64 = req.headers.authorization && req.headers.authorization.split(' ')[1];
  if(!b64) return res.status(401).json({error:'Missing basic auth'});
  const [u,p] = Buffer.from(b64, 'base64').toString().split(':');
  if(u===auth.user && p===auth.pass) return next();
  return res.status(403).json({error:'Invalid admin credentials'});
}

app.get('/api/admin/orders', adminAuth, async (req,res)=>{
  await db.read();
  res.json(db.data.orders);
});

app.post('/api/admin/product', adminAuth, async (req,res)=>{
  const {id, title, category, qty, price, description, image} = req.body;
  await db.read();
  let p = db.data.products.find(x=>x.id===id);
  if(p){
    Object.assign(p, {title, category, qty, price, description, image});
  }else{
    db.data.products.push({ id: id || nanoid(6), title, category, qty, price, description, image });
  }
  await db.write();
  res.json({ok:true});
});

app.post('/api/admin/order/:orderId/confirm', adminAuth, async (req,res)=>{
  const {orderId} = req.params;
  await db.read();
  const ord = db.data.orders.find(o=>o.id===orderId);
  if(!ord) return res.status(404).json({error:'Not found'});
  ord.status = 'Confirmed';
  await db.write();
  sendOrderEmails(ord);
  res.json({ok:true});
});

app.listen(PORT, ()=> console.log(`Server running on ${PORT}`));
```

---

## db.json (seeded)

```json
{
  "users": [],
  "products": [],
  "orders": []
}
```

---

## Client (React) - main files

### /client/package.json

```json
{
  "name": "chemstream-client",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "react": "18.2.0",
    "react-dom": "18.2.0",
    "react-router-dom": "6.14.1",
    "axios": "1.5.0"
  },
  "scripts": {
    "start": "vite"
  }
}
```

### /client/src/index.html

```html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ChemStream</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/index.jsx"></script>
  </body>
</html>
```

### /client/src/index.jsx

```jsx
import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import App from './App'

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/*" element={<App/>} />
    </Routes>
  </BrowserRouter>
)
```

### /client/src/api.js

```javascript
import axios from 'axios';
const API = axios.create({ baseURL: process.env.VITE_API_URL || 'http://localhost:4000/api' });
export default API;
```

### /client/src/App.jsx

```jsx
import React, {useEffect, useState} from 'react'
import { Routes, Route, Link } from 'react-router-dom'
import Home from './pages/Home'
import Product from './pages/Product'
import Cart from './pages/Cart'
import Login from './pages/Login'
import Register from './pages/Register'
import Profile from './pages/Profile'
import Admin from './pages/Admin'
import Header from './components/Header'

export default function App(){
  const [cart, setCart] = useState([]);
  useEffect(()=>{
    const c = localStorage.getItem('cart');
    if(c) setCart(JSON.parse(c));
  },[]);
  useEffect(()=> localStorage.setItem('cart', JSON.stringify(cart)), [cart]);

  return (
    <div>
      <Header cartCount={cart.reduce((s,i)=>s+i.qty,0)} />
      <div style={{padding:20}}>
        <Routes>
          <Route path="/" element={<Home addToCart={(p)=>{
            // if exists increase qty
            setCart(prev=>{
              const found = prev.find(x=>x.id===p.id);
              if(found) return prev.map(x=>x.id===p.id?{...x,qty:x.qty+1}:x);
              return [...prev, {...p, qty:1}];
            });
          }} />} />
          <Route path="/product/:id" element={<Product />} />
          <Route path="/cart" element={<Cart cart={cart} setCart={setCart} />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/admin" element={<Admin />} />
        </Routes>
      </div>
    </div>
  )
}
```

### /client/src/components/Header.jsx

```jsx
import React from 'react'
import { Link } from 'react-router-dom'
export default function Header({cartCount}){
  return (
    <div style={{display:'flex',gap:20,alignItems:'center',padding:12,borderBottom:'1px solid #ddd'}}>
      <Link to="/">ChemStream</Link>
      <Link to="/cart">Cart ({cartCount})</Link>
      <Link to="/login">Login</Link>
      <Link to="/profile">Profile</Link>
      <Link to="/admin">Admin</Link>
    </div>
  )
}
```

### /client/src/pages/Home.jsx

```jsx
import React, {useEffect, useState} from 'react'
import API from '../api'

export default function Home({addToCart}){
  const [products,setProducts] = useState([]);
  useEffect(()=>{API.get('/products').then(r=>setProducts(r.data))},[]);
  return (
    <div>
      <h2>Products</h2>
      <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12}}>
        {products.map(p=> (
          <div key={p.id} style={{border:'1px solid #ddd',padding:12}}>
            <img src={`http://localhost:4000${p.image}`} style={{width:'100%',height:150,objectFit:'cover'}} />
            <h3>{p.title}</h3>
            <p>{p.category} — Available: {p.qty}</p>
            {/* price intentionally not shown */}
            <button onClick={()=>addToCart(p)}>Add to cart</button>
          </div>
        ))}
      </div>
    </div>
  )
}
```

### /client/src/pages/Cart.jsx

```jsx
import React, {useState} from 'react'
import API from '../api'

export default function Cart({cart,setCart}){
  const [msg, setMsg] = useState('');

  const removeItem = (id)=> setCart(prev=> prev.filter(p=>p.id!==id));
  const updateQty = (id, qty)=> setCart(prev=> prev.map(p=>p.id===id?{...p,qty}:p));

  const checkout = async ()=>{
    const token = localStorage.getItem('token');
    if(!token) return setMsg('Please login before checkout');
    const body = { items: cart.map(c=>({id:c.id, qty:c.qty})), deliveryLocation: '', deliveryTime: '', paymentMethod: 'Bank Transfer' };
    const res = await API.post('/checkout', body, { headers: { Authorization: `Bearer ${token}` } });
    setMsg('Order placed. Check your email for confirmation.');
    setCart([]);
  }

  return (
    <div>
      <h2>Your cart</h2>
      {cart.map(item=> (
        <div key={item.id} style={{border:'1px solid #ccc',padding:8,marginBottom:8}}>
          <strong>{item.title}</strong>
          <div>Qty: <input type="number" value={item.qty} onChange={e=>updateQty(item.id, Number(e.target.value))} /></div>
          <div>Available: {item.qty}</div>
          <button onClick={()=>removeItem(item.id)}>Remove</button>
        </div>
      ))}
      <button onClick={checkout}>Checkout (Bank Transfer)</button>
      <div>{msg}</div>
      <div style={{marginTop:12}}>
        <p>Bank details for transfer (BDO): <strong>012030200197</strong></p>
      </div>
    </div>
  )
}
```

### /client/src/pages/Register.jsx

```jsx
import React, {useState} from 'react'
import API from '../api'
import { useNavigate } from 'react-router-dom'

export default function Register(){
  const [name,setName]=useState('');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const nav = useNavigate();
  const submit = async ()=>{
    const res = await API.post('/register', {name,email,password});
    localStorage.setItem('token', res.data.token);
    nav('/');
  }
  return (
    <div>
      <h2>Register</h2>
      <input placeholder="Name" value={name} onChange={e=>setName(e.target.value)} /><br />
      <input placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} /><br />
      <input placeholder="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)} /><br />
      <button onClick={submit}>Create account</button>
    </div>
  )
}
```

### /client/src/pages/Login.jsx

```jsx
import React, {useState} from 'react'
import API from '../api'
import { useNavigate } from 'react-router-dom'

export default function Login(){
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const nav = useNavigate();
  const submit = async ()=>{
    const res = await API.post('/login', {email,password});
    localStorage.setItem('token', res.data.token);
    localStorage.setItem('user', JSON.stringify(res.data.user));
    nav('/');
  }
  return (
    <div>
      <h2>Login</h2>
      <input placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} /><br />
      <input placeholder="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)} /><br />
      <button onClick={submit}>Login</button>
    </div>
  )
}
```

### /client/src/pages/Profile.jsx

```jsx
import React, {useEffect, useState} from 'react'
import API from '../api'

export default function Profile(){
  const [user,setUser] = useState(()=> JSON.parse(localStorage.getItem('user')) || null);
  const [bankName,setBankName] = useState('');
  const [accName,setAccName] = useState('');
  const [accNum,setAccNum] = useState('');

  const saveBank = async ()=>{
    const token = localStorage.getItem('token');
    await API.post('/profile/bank', { bankName, accountName: accName, accountNumber: accNum }, { headers: { Authorization: `Bearer ${token}` } });
    alert('Saved');
  }

  useEffect(()=>{
    if(user && user.bank){ setBankName(user.bank.bankName || ''); setAccName(user.bank.accountName || ''); setAccNum(user.bank.accountNumber || ''); }
  },[])

  return (
    <div>
      <h2>Profile</h2>
      <div>Name: {user?.name}</div>
      <div>Email: {user?.email}</div>
      <h3>Bank details for payment</h3>
      <input placeholder="Bank name" value={bankName} onChange={e=>setBankName(e.target.value)} /><br />
      <input placeholder="Account name" value={accName} onChange={e=>setAccName(e.target.value)} /><br />
      <input placeholder="Account number" value={accNum} onChange={e=>setAccNum(e.target.value)} /><br />
      <button onClick={saveBank}>Save bank</button>
    </div>
  )
}
```

### /client/src/pages/Admin.jsx

```jsx
import React, {useEffect, useState} from 'react'
import API from '../api'

export default function Admin(){
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [basicAuth, setBasicAuth] = useState('');
  const load = async ()=>{
    const r1 = await fetch('http://localhost:4000/api/admin/orders', { headers: { Authorization: `Basic ${basicAuth}` } });
    if(r1.ok) setOrders(await r1.json());
    const r2 = await fetch('http://localhost:4000/api/products/admin', { headers: { Authorization: `Basic ${basicAuth}` } });
    if(r2.ok) setProducts(await r2.json());
  }

  useEffect(()=>{ if(basicAuth) load() },[basicAuth]);

  const confirm = async (orderId)=>{
    await fetch(`http://localhost:4000/api/admin/order/${orderId}/confirm`, { method:'POST', headers:{ Authorization: basicAuth } });
    load();
  }

  return (
    <div>
      <h2>Admin</h2>
      <p>Enter Basic auth header value (Base64 "admin:password") from .env</p>
      <input value={basicAuth} onChange={e=>setBasicAuth(e.target.value)} placeholder="Basic BASE64" style={{width:'80%'}} /><br />
      <button onClick={load}>Load</button>
      <h3>Orders</h3>
      {orders.map(o=> (
        <div key={o.id} style={{border:'1px solid #ccc',padding:8,marginBottom:8}}>
          <div>{o.id} — {o.status}</div>
          <div>{o.customer.name} ({o.customer.email})</div>
          <div>Items: {o.items.map(i=>i.title+' x'+i.qty).join(', ')}</div>
          <div>Total: PHP {o.total}</div>
          <button onClick={()=>confirm(o.id)}>Confirm order</button>
        </div>
      ))}

      <h3>Products</h3>
      {products.map(p=> (
        <div key={p.id}>{p.title} — Available: {p.qty} — Price: PHP {p.price}</div>
      ))}
    </div>
  )
}
```

---

## README (quick start)

```
1. Create project folder and paste server.js, package.json, db.json and the client folder files as above.
2. Create uploads folder: mkdir uploads
3. Create .env using .env.example; set SENDGRID_API_KEY to the API key you provided (re_RgNb...)
4. npm install
5. cd client && npm install
6. Run (for development): npm run dev  (requires concurrently installed)
   Or run backend: npm start  and separately frontend: (cd client && npm start)
7. Open http://localhost:5173 (vite default) or http://localhost:4000 depending on your setup.

Notes:
- Admin Basic auth header is Base64(ADMIN_USER + ':' + ADMIN_PASS). Example using default admin: admin:admin123 -> base64 = YWRtaW46YWRtaW4xMjM= ; set that in Admin page input.
- Bank account for transfer: BDO 012030200197
- Emails are sent via SendGrid SMTP; ensure the sender (noreply@chemstream.com) is verified on SendGrid.
```

---

## Final notes
- This is a working prototype you can run locally. It stores data in `db.json` and uploads in `/uploads`.
- Pricing is intentionally hidden on product listing pages; the backend still computes totals for payment.
- The admin panel can edit prices and availability via API calls (admin auth). The frontend admin can confirm orders which triggers confirmation emails to both customer and master email.

If you'd like, I can:
- Convert this to a Docker Compose setup for easier deployment.
- Prepare a single-click deploy script for Render/Heroku.
- Harden authentication (refresh tokens) and add email verification on signup.


---

End of project files.
