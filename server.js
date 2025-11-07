// server.js — fresh chat (no saved history) + admin (broadcast/kick) + clear on leave
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = (process.env.ADMIN_KEY || "Anmol1314").trim();

// -------- Static --------
app.use(express.static(__dirname));
app.get("/", function (req, res) { res.sendFile(path.join(__dirname, "index.html")); });
app.get("/chat.html", function (req, res) { res.sendFile(path.join(__dirname, "chat.html")); });

// -------- State --------
var onlineUsers = {}; // socket.id -> username

io.on("connection", function (socket) {
  // ---- JOIN ----
  socket.on("join", function (user) {
    try {
      if (!user || !user.username) {
        socket.emit("joinError", { message: "Invalid user data" });
        return;
      }
      var username = String(user.username).trim();
      if (!username) {
        socket.emit("joinError", { message: "Empty username" });
        return;
      }
      // ensure unique username
      var usernames = Object.values(onlineUsers);
      if (usernames.indexOf(username) !== -1) {
        socket.emit("joinError", { message: "Username already taken" });
        return;
      }

      var clientKey = (user.adminKey || "").trim();
      var isAdmin = clientKey === ADMIN_KEY;

      // store
      socket.user = { username: username, gender: user.gender, age: user.age, isAdmin: isAdmin };
      onlineUsers[socket.id] = username;

      // welcome this user
      socket.emit("joinSuccess", {
        username: username,
        isAdmin: isAdmin,
        onlineUsers: Object.values(onlineUsers),
        onlineCount: Object.keys(onlineUsers).length
      });

      // notify others
      socket.broadcast.emit("userJoined", {
        username: username,
        onlineUsers: Object.values(onlineUsers),
        onlineCount: Object.keys(onlineUsers).length
      });
    } catch (e) {
      console.error("Join error:", e);
      socket.emit("joinError", { message: "Server error" });
    }
  });

  // ---- PUBLIC MESSAGE ----
  socket.on("message", function (text) {
    if (!socket.user) return;
    var t = String(text || "").trim();
    if (!t) return;
    var msg = { from: socket.user.username, text: t, time: new Date().toISOString() };
    io.emit("message", msg);
  });

  // ---- PRIVATE MESSAGE ----
  socket.on("privateMessage", function (payload) {
    if (!socket.user) return;
    var to = payload && payload.to ? String(payload.to).trim() : "";
    var text = payload && payload.text ? String(payload.text).trim() : "";
    if (!to || !text) return;

    var targetId = null;
    for (var id in onlineUsers) {
      if (onlineUsers[id] === to) { targetId = id; break; }
    }
    if (!targetId) {
      socket.emit("system", { text: 'User "' + to + '" not found.', time: new Date().toISOString() });
      return;
    }

    var dm = { from: socket.user.username, to: to, text: text, time: new Date().toISOString() };
    io.to(targetId).emit("privateMessage", dm);
    socket.emit("privateMessage", dm);
  });

  // ---- ADMIN: BROADCAST ----
  socket.on("adminBroadcast", function (text) {
    if (!(socket.user && socket.user.isAdmin)) {
      socket.emit("adminAck", { action: "broadcast", ok: false, error: "Not admin" });
      return;
    }
    var t = String(text || "").trim();
    if (!t) {
      socket.emit("adminAck", { action: "broadcast", ok: false, error: "Empty message" });
      return;
    }
    io.emit("system", { text: "ADMIN: " + t, time: new Date().toISOString() });
    socket.emit("adminAck", { action: "broadcast", ok: true });
  });

  // ---- ADMIN: KICK ----
  socket.on("kickUser", function (payload) {
    if (!(socket.user && socket.user.isAdmin)) {
      socket.emit("adminAck", { action: "kick", ok: false, error: "Not admin" });
      return;
    }
    var username = payload && payload.username ? String(payload.username).trim() : "";
    if (!username) {
      socket.emit("adminAck", { action: "kick", ok: false, error: "Missing username" });
      return;
    }

    var targetId = null;
    for (var id in onlineUsers) {
      if (onlineUsers[id] === username) { targetId = id; break; }
    }
    if (!targetId) {
      socket.emit("adminAck", { action: "kick", ok: false, error: "User not found" });
      return;
    }

    io.to(targetId).emit("kicked", { reason: "Kicked by admin" });
    var s = io.sockets.sockets.get(targetId);
    if (s) { s.disconnect(true); }
    socket.emit("adminAck", { action: "kick", ok: true, username: username });
  });

  // ---- DISCONNECT ----
  socket.on("disconnect", function () {
    if (socket.user) {
      var left = socket.user.username;
      delete onlineUsers[socket.id];

      // notify user left
      io.emit("userLeft", {
        username: left,
        onlineUsers: Object.values(onlineUsers),
        onlineCount: Object.keys(onlineUsers).length
      });

      // clear chat for everyone right away
      io.emit("clearChat");

      console.log(left + " left (chat cleared for all)");
    }
  });
});

server.listen(PORT, function () {
  console.log("🚀 Server running at http://localhost:" + PORT);
});
