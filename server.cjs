const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {Server} = require('socket.io');
const {shapes} = require('./public/glyphs.json');
const root = path.join(__dirname, 'public');
const MAX_PARTICIPANTS = 30;
function createDemo() {
 const server = http.createServer((req,res)=>{
  const pathname = new URL(req.url,'http://localhost').pathname;
  const files = {'/':'index.html','/app.js':'app.js','/style.css':'style.css','/glyphs.json':'glyphs.json','/PunchCardTimes-Regular.otf':'PunchCardTimes-Regular.otf'};
  const file = files[pathname];
  if(!file){res.writeHead(404);res.end('Not found');return;}
  const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.otf':'font/otf'};
  res.setHeader('Content-Type',mime[path.extname(file)]+'; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  fs.createReadStream(path.join(root,file)).pipe(res);
 });
 const io = new Server(server,{maxHttpBufferSize:32768});
 const rooms = new Map();
 io.on('connection',socket=>{
  let roomId=null,slot=null,lastUpdate=0;
  socket.on('join-room',(request,ack=()=>{})=>{
   const id=typeof request==='string'?request:request?.room;
   const name=typeof request?.name==='string'?request.name.trim().slice(0,24):'Guest';
   if(!name){ack({ok:false,error:'Please enter your name.'});return;}
   if(roomId){ack({ok:false,error:'Already in a room.'});return;}
   if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{4,40}$/.test(id)){ack({ok:false,error:'Use 4–40 letters, numbers, - or _.'});return;}
   const room=rooms.get(id)||new Map();
   if(room.size>=MAX_PARTICIPANTS){ack({ok:false,error:'This room already has 30 people. Try a new room.'});return;}
   slot=Array.from({length:MAX_PARTICIPANTS},(_,i)=>'P'+(i+1)).find(id=>!room.has(id));roomId=id;room.set(slot,{socketId:socket.id,name,cards:[]});rooms.set(id,room);socket.join(id);
   ack({ok:true,slot,peers:[...room].map(([slot,p])=>({slot,name:p.name,cards:p.cards})),messages:room.messages||[]});
   io.to(id).emit('presence',{slots:[...room.keys()],peers:[...room].map(([slot,p])=>({slot,name:p.name}))});
  });
  socket.on('card-update',(data,ack=()=>{})=>{
   if(!roomId){ack({ok:false});return;}
   const now=Date.now();
   if(now-lastUpdate<15){ack({ok:false,error:'Please slow down.'});return;}
   if(!data||!Array.isArray(data.cards)||data.cards.length>1200||!data.cards.every(c=>Number.isInteger(c)&&c>=-2&&c<shapes.length)||!(data.play===null||(Number.isInteger(data.play)&&data.play>=0&&data.play<shapes.length&&data.cards.includes(data.play)))){ack({ok:false,error:'Invalid card.'});return;}
   lastUpdate=now;
   const room=rooms.get(roomId),peer=room?.get(slot);
   if(!peer)return;
   peer.cards=data.cards.slice();
   socket.to(roomId).emit('card-update',{slot,cards:peer.cards,play:data.play});
   ack({ok:true});
  });
  socket.on('send-message',(data,ack=()=>{})=>{
   const room=rooms.get(roomId);
   if(!room||!data||!Array.isArray(data.cards)||!data.cards.length||data.cards.length>1200||!data.cards.every(c=>Number.isInteger(c)&&c>=-2&&c<shapes.length)){ack({ok:false,error:'Invalid message.'});return;}
   const message={id:require('node:crypto').randomUUID(),slot,name:room.get(slot).name,cards:data.cards.slice(),at:Date.now()};
   room.messages=room.messages||[];room.messages.push(message);if(room.messages.length>100)room.messages.shift();
   room.get(slot).cards=[];
   io.to(roomId).emit('message',message);
   socket.to(roomId).emit('card-update',{slot,cards:[],play:null});
   ack({ok:true});
  });
  socket.on('disconnect',()=>{
   if(!roomId)return;
   const room=rooms.get(roomId);room?.delete(slot);
   if(!room?.size)rooms.delete(roomId);
   else io.to(roomId).emit('presence',{slots:[...room.keys()],peers:[...room].map(([slot,p])=>({slot,name:p.name}))});
  });
 });
 return {server,io,rooms};
}
if(require.main===module){const {server}=createDemo();const port=Number(process.env.PORT)||3211;server.listen(port,'0.0.0.0',()=>{console.log(`Punch card chat: http://localhost:${port}`);const interfaces=require('node:os').networkInterfaces();for(const entries of Object.values(interfaces))for(const item of entries||[])if(item.family==='IPv4'&&!item.internal)console.log(`Same Wi-Fi: http://${item.address}:${port}`);});}
module.exports={createDemo};
