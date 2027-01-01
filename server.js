const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const rooms = new Map();
const catalogue = [
 ["Virat Kohli","Batter","India",2],["Rohit Sharma","Batter","India",2],
 ["Jasprit Bumrah","Bowler","India",2],["Hardik Pandya","All-rounder","India",1.5],
 ["MS Dhoni","Wicketkeeper","India",1.5],["Suryakumar Yadav","Batter","India",1.5],
 ["Rashid Khan","Bowler","Afghanistan",1.5],["Jos Buttler","Wicketkeeper","England",1.5],
 ["Ravindra Jadeja","All-rounder","India",1.5],["Pat Cummins","Bowler","Australia",1.5],
 ["Shubman Gill","Batter","India",1],["Trent Boult","Bowler","New Zealand",1],
 ["KL Rahul","Wicketkeeper","India",1],["Andre Russell","All-rounder","West Indies",1.5],
 ["Rinku Singh","Batter","India",1],["Mohammed Siraj","Bowler","India",1],
 ["Sanju Samson","Wicketkeeper","India",1],["Glenn Maxwell","All-rounder","Australia",1]
];
const code = () => Math.random().toString(36).slice(2,8).toUpperCase();
const cleanName = n => String(n || "Player").trim().slice(0,18) || "Player";
function publicState(r) {
 return {
  code:r.code, phase:r.phase, hostId:r.hostId,
  players:r.players.map(p=>({id:p.id,name:p.name,purse:p.purse,squad:p.squad})),
  current:r.current ? {name:r.current[0],role:r.current[1],country:r.current[2],base:r.current[3]} : null,
  bid:r.bid, highBidder:r.highBidder, auctionIndex:r.auctionIndex,
  totalLots:r.lots.length, overs:r.overs, score:r.score, wickets:r.wickets,
  balls:r.balls, lastEvent:r.lastEvent
 };
}
function emitRoom(r) { io.to(r.code).emit("state", publicState(r)); }
function beginNext(r) {
 if (r.auctionIndex >= r.lots.length) {
  r.phase="auction-complete"; r.current=null; r.lastEvent="Auction complete"; emitRoom(r); return;
 }
 r.current=r.lots[r.auctionIndex]; r.bid=r.current[3]; r.highBidder=null;
 r.lastEvent="Next player is up for auction"; emitRoom(r);
}
io.on("connection", socket => {
 socket.on("createRoom", ({name, maxPlayers, purse}, cb) => {
  let roomCode; do { roomCode=code(); } while(rooms.has(roomCode));
  const r={code:roomCode,hostId:socket.id,phase:"lobby",players:[],lots:[],auctionIndex:0,current:null,bid:0,highBidder:null,overs:5,score:0,wickets:0,balls:0,lastEvent:"Waiting for friends"};
  rooms.set(roomCode,r); socket.join(roomCode);
  const p={id:socket.id,name:cleanName(name),purse:Math.max(20,Math.min(500,Number(purse)||100)),squad:[]};
  r.players.push(p); socket.data.room=roomCode;
  cb({ok:true,code:roomCode}); emitRoom(r);
 });
 socket.on("joinRoom", ({code:raw,name}, cb) => {
  const c=String(raw||"").trim().toUpperCase(), r=rooms.get(c);
  if(!r) return cb({ok:false,error:"Room code not found"});
  if(r.phase!=="lobby") return cb({ok:false,error:"Auction already started"});
  if(r.players.length>=10) return cb({ok:false,error:"Room is full (10 players max)"});
  const p={id:socket.id,name:cleanName(name),purse:100,squad:[]};
  r.players.push(p); socket.join(c); socket.data.room=c; cb({ok:true,code:c}); emitRoom(r);
 });
 socket.on("startAuction", ({overs}, cb) => {
  const r=rooms.get(socket.data.room);
  if(!r) return cb?.({ok:false,error:"Room missing"});
  if(socket.id!==r.hostId) return cb?.({ok:false,error:"Only room host can start"});
  if(r.players.length<2) return cb?.({ok:false,error:"Need at least 2 friends"});
  r.phase="auction"; r.overs=[2,3,5,10,20].includes(+overs)?+overs:5;
  r.lots=[...catalogue].sort(()=>Math.random()-.5).slice(0,Math.min(catalogue.length,r.players.length*3));
  r.auctionIndex=0; beginNext(r); cb?.({ok:true});
 });
 socket.on("placeBid", cb => {
  const r=rooms.get(socket.data.room); if(!r||r.phase!=="auction") return cb?.({ok:false,error:"Auction is not active"});
  const p=r.players.find(x=>x.id===socket.id); if(!p) return;
  if(r.highBidder===socket.id) return cb?.({ok:false,error:"You already hold the highest bid"});
  const next=+(r.bid+0.5).toFixed(2);
  if(next>p.purse) return cb?.({ok:false,error:"Not enough purse"});
  r.bid=next; r.highBidder=socket.id; r.lastEvent=p.name+" bid ₹"+next.toFixed(2)+" Cr"; emitRoom(r); cb?.({ok:true});
 });
 socket.on("passPlayer", cb => {
  const r=rooms.get(socket.data.room); if(!r||r.phase!=="auction") return;
  const p=r.players.find(x=>x.id===socket.id); if(!p) return;
  // Passing is informational; host closes each lot to avoid race conditions.
  r.lastEvent=p.name+" passed"; emitRoom(r); cb?.({ok:true});
 });
 socket.on("closeLot", cb => {
  const r=rooms.get(socket.data.room); if(!r||r.phase!=="auction") return;
  if(socket.id!==r.hostId) return cb?.({ok:false,error:"Only host can close the lot"});
  if(r.highBidder){
   const p=r.players.find(x=>x.id===r.highBidder);
   if(p && p.purse>=r.bid){p.purse=+(p.purse-r.bid).toFixed(2);p.squad.push({name:r.current[0],role:r.current[1],cost:r.bid});r.lastEvent=r.current[0]+" sold to "+p.name+" for ₹"+r.bid.toFixed(2)+" Cr";}
  } else r.lastEvent=r.current[0]+" went unsold";
  r.auctionIndex++; beginNext(r); cb?.({ok:true});
 });
 socket.on("startMatch", cb => {
  const r=rooms.get(socket.data.room); if(!r||r.phase!=="auction-complete") return cb?.({ok:false,error:"Finish the auction first"});
  if(socket.id!==r.hostId) return cb?.({ok:false,error:"Only host can start"});
  r.phase="match";r.score=0;r.wickets=0;r.balls=0;r.lastEvent="Match started";emitRoom(r);cb?.({ok:true});
 });
 socket.on("playBall", ({action,style}, cb) => {
  const r=rooms.get(socket.data.room); if(!r||r.phase!=="match") return cb?.({ok:false,error:"Match is not active"});
  if(r.balls>=r.overs*6||r.wickets>=10) return cb?.({ok:false,error:"Innings complete"});
  // Server rolls the outcome so every connected phone sees the same result.
  const x=Math.random(); let runs=0, out=false;
  if(action==="bat"){
   const probs=style==="defend"?[.42,.34,.14,.07,.02,.01]:style==="loft"?[.18,.12,.15,.15,.2,.2]:[.22,.28,.2,.12,.1,.08];
   let acc=0; const outcomes=[0,1,2,3,4,6];
   for(let i=0;i<probs.length;i++){acc+=probs[i];if(x<acc){runs=outcomes[i];break;}}
   if(x<.055) out=true;
  } else {
   if(x<.10) out=true; else if(x<.26) runs=0; else if(x<.76) runs=1; else if(x<.91) runs=4; else runs=6;
  }
  if(out) r.wickets++; else r.score+=runs;
  r.balls++;r.lastEvent=out?"WICKET!":(action==="bat"?"Batting: ":"Bowling: ")+(runs===6?"SIX!":runs===4?"FOUR!":runs+" run(s)");
  emitRoom(r);cb?.({ok:true});
 });
 socket.on("disconnect",()=>{
  const c=socket.data.room,r=rooms.get(c);if(!r)return;
  r.players=r.players.filter(p=>p.id!==socket.id);
  if(!r.players.length){rooms.delete(c);return;}
  if(r.hostId===socket.id)r.hostId=r.players[0].id;
  emitRoom(r);
 });
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log("Friends IPL server listening on "+PORT));
