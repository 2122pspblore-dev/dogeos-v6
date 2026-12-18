const STORAGE_KEY = "nebulaos-messages-local-v1";
const SESSION_KEY = "nebulaos-messages-session-v1";
const MAX_MESSAGE_LENGTH = 1200;
const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

const emptyDb = () => ({
  users: [], messages: [], groups: [], groupMembers: [], attachments: [],
  reactions: [], mutes: [], readStates: [], reports: []
});

function readDb() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    return parsed && typeof parsed === "object" ? { ...emptyDb(), ...parsed } : emptyDb();
  } catch {
    return emptyDb();
  }
}

function writeDb(db) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    throw new Error("Browser storage is full. Remove some old Messages attachments or clear local Messages data.");
  }
}

function id() {
  return window.crypto?.randomUUID?.() || "local-" + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id, username: user.username, avatarUrl: user.avatarUrl || null,
    createdAt: user.createdAt, bio: user.bio || "", statusMessage: user.statusMessage || "",
    bannerColor: user.bannerColor || "#172554", presence: "online", lastSeenAt: null,
    isModerator: false, isAdmin: false, title: null, isGuest: Boolean(user.isGuest)
  };
}

function currentUser(db) {
  let currentId = "";
  try { currentId = window.localStorage.getItem(SESSION_KEY) || ""; } catch {}
  return db.users.find((user) => user.id === currentId) || null;
}

function saveSession(userId) {
  try { window.localStorage.setItem(SESSION_KEY, userId); } catch {}
}

function groupFor(db, group, viewerId) {
  return {
    id: group.id, name: group.name, createdAt: group.createdAt,
    inviteCode: group.inviteCode, isOwner: group.createdBy === viewerId,
    memberCount: db.groupMembers.filter((m) => m.groupId === group.id).length
  };
}

function isMember(db, groupId, userId) {
  return db.groupMembers.some((m) => m.groupId === groupId && m.userId === userId);
}

function peerFor(message, userId) {
  return message.senderId === userId ? message.recipientId : message.senderId;
}

function messageFor(db, message, viewerId) {
  const parent = db.messages.find((m) => m.id === message.replyToId);
  const reactionMap = new Map();
  for (const reaction of db.reactions.filter((r) => r.messageId === message.id)) {
    const entry = reactionMap.get(reaction.emoji) || { emoji: reaction.emoji, count: 0, reacted: false };
    entry.count += 1;
    if (reaction.userId === viewerId) entry.reacted = true;
    reactionMap.set(reaction.emoji, entry);
  }
  const attachment = db.attachments.find((a) => a.id === message.attachmentId);
  return {
    id: message.id, channel: message.channel, groupId: message.groupId || null,
    text: message.text || "", createdAt: message.createdAt, editedAt: message.editedAt || null,
    pinned: Boolean(message.pinned), replyToId: message.replyToId || null,
    replyTo: parent ? { id: parent.id, text: parent.text || "Attachment", sender: publicUser(db.users.find((u) => u.id === parent.senderId)) } : null,
    sender: publicUser(db.users.find((u) => u.id === message.senderId)),
    attachment: attachment ? { id: attachment.id, name: attachment.name, type: attachment.type, size: attachment.size, url: attachment.dataUrl } : null,
    reactions: [...reactionMap.values()], receipt: null, readCount: 0,
    isAnnouncement: false, isAdminMessage: false, isAdminNotice: false
  };
}

function parseBody(options) {
  if (!options?.body) return {};
  try { return typeof options.body === "string" ? JSON.parse(options.body) : options.body; } catch { return {}; }
}

function fail(message) {
  throw new Error(message);
}

export async function apiRequest(path, options = {}) {
  const url = new URL(path, window.location.origin);
  const route = url.pathname.replace(/^\/api\/messages\/?/, "");
  const method = String(options.method || "GET").toUpperCase();
  const body = parseBody(options);
  const db = readDb();
  let user = currentUser(db);
  const ok = (data = {}) => {
    writeDb(db);
    return data;
  };
  const requireUser = () => user || fail("Sign in to NebulaOS Messages first.");
  const getConversationMessages = (channel, peerId, groupId) => db.messages.filter((m) => {
    if (m.channel !== channel) return false;
    if (channel === "global") return true;
    if (channel === "group") return m.groupId === groupId;
    return [m.senderId, m.recipientId].includes(user.id) && [m.senderId, m.recipientId].includes(peerId);
  });

  if (route === "session" && method === "GET") return { user: publicUser(user) };
  if (route === "os-session" && method === "POST") {
    const username = String(body.username || "").trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) fail("Usernames must be 3–20 characters and use only letters, numbers, and underscores.");
    let account = db.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    if (!account) {
      account = { id: id(), username, createdAt: Date.now(), bio: "", statusMessage: "", bannerColor: "#172554" };
      db.users.push(account);
    }
    saveSession(account.id);
    user = account;
    return ok({ user: publicUser(account), osLinked: true });
  }
  if (route === "guest" && method === "POST") {
    const account = { id: id(), username: "Guest" + Math.floor(1000 + Math.random() * 9000), isGuest: true, createdAt: Date.now(), bio: "", statusMessage: "", bannerColor: "#172554" };
    db.users.push(account);
    saveSession(account.id);
    return ok({ user: publicUser(account) });
  }
  if ((route === "register" || route === "login") && method === "POST") {
    const username = String(body.username || "").trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) fail("Usernames must be 3–20 characters and use only letters, numbers, and underscores.");
    let account = db.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    if (!account) {
      account = { id: id(), username, createdAt: Date.now(), bio: "", statusMessage: "", bannerColor: "#172554" };
      db.users.push(account);
    }
    saveSession(account.id);
    user = account;
    return ok({ user: publicUser(account) });
  }
  if (route === "logout" && method === "POST") {
    try { window.localStorage.removeItem(SESSION_KEY); } catch {}
    return { ok: true };
  }

  requireUser();
  if (route === "presence" && method === "POST") return ok({ ok: true });
  if (route === "conversations" && method === "GET") {
    const latest = new Map();
    for (const message of db.messages.filter((m) => m.channel === "dm" && (m.senderId === user.id || m.recipientId === user.id))) {
      const peerId = peerFor(message, user.id);
      const previous = latest.get(peerId);
      if (!previous || previous.createdAt < message.createdAt) latest.set(peerId, message);
    }
    const conversations = [...latest.entries()].map(([peerId, last]) => ({
      user: publicUser(db.users.find((u) => u.id === peerId)),
      lastMessage: last.text || "", createdAt: last.createdAt
    })).filter((c) => c.user).sort((a, b) => b.createdAt - a.createdAt);
    return { conversations };
  }
  if (route === "groups" && method === "GET") return { groups: db.groups.filter((g) => isMember(db, g.id, user.id)).map((g) => groupFor(db, g, user.id)) };
  if (route === "groups/join" && method === "POST") {
    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    if (name.length < 3 || name.length > 40) fail("Group names must be 3–40 characters.");
    let group = db.groups.find((g) => g.name.toLowerCase() === name.toLowerCase() || g.inviteCode.toLowerCase() === name.toLowerCase());
    let created = false;
    if (!group) {
      group = { id: id(), name, createdBy: user.id, inviteCode: Math.random().toString(36).slice(2, 10).toUpperCase(), createdAt: Date.now() };
      db.groups.push(group); created = true;
    }
    if (!isMember(db, group.id, user.id)) db.groupMembers.push({ groupId: group.id, userId: user.id });
    return ok({ group: groupFor(db, group, user.id), created, joined: true });
  }
  if (route === "groups/members" && method === "GET") {
    const groupId = url.searchParams.get("groupId");
    const group = db.groups.find((g) => g.id === groupId);
    if (!group || !isMember(db, groupId, user.id)) fail("Join that group first.");
    return { group: groupFor(db, group, user.id), members: db.groupMembers.filter((m) => m.groupId === groupId).map((m) => ({ id: m.userId, username: db.users.find((u) => u.id === m.userId)?.username || "Unknown", owner: group.createdBy === m.userId })) };
  }
  if (route === "groups/manage" && method === "POST") {
    const group = db.groups.find((g) => g.id === body.groupId);
    if (!group || group.createdBy !== user.id) fail("Only the group owner can manage this group.");
    if (body.action === "rename") group.name = String(body.name || "").trim().slice(0, 40);
    else if (body.action === "kick") db.groupMembers = db.groupMembers.filter((m) => !(m.groupId === group.id && m.userId === body.userId));
    else if (body.action === "invite-code") group.inviteCode = Math.random().toString(36).slice(2, 10).toUpperCase();
    return ok({ group: groupFor(db, group, user.id), ok: true });
  }
  if (route === "messages" && method === "GET") {
    const channel = url.searchParams.get("channel") || "global";
    const peerId = url.searchParams.get("with");
    const groupId = url.searchParams.get("groupId");
    const found = getConversationMessages(channel, peerId, groupId);
    if (channel === "group" && !isMember(db, groupId, user.id)) fail("Join that group before opening its messages.");
    return { messages: found.slice(-250).map((m) => messageFor(db, m, user.id)) };
  }
  if (route === "messages" && method === "POST") {
    const channel = body.channel || "global";
    const text = String(body.text || "").trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text && !body.attachmentId) fail("Write a message or attach a file.");
    if (channel === "dm" && (!body.recipientId || body.recipientId === user.id)) fail("Choose a valid direct-message conversation.");
    if (channel === "group" && !isMember(db, body.groupId, user.id)) fail("Join that group before sending messages there.");
    const message = {
      id: id(), channel, senderId: user.id, recipientId: channel === "dm" ? body.recipientId : null,
      groupId: channel === "group" ? body.groupId : null, text, attachmentId: body.attachmentId || null,
      replyToId: body.replyToId || null, pinned: false, createdAt: Date.now()
    };
    db.messages.push(message);
    if (db.messages.length > 3000) db.messages.splice(0, db.messages.length - 3000);
    return ok({ message: messageFor(db, message, user.id) });
  }
  if (route === "users" && method === "GET") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    return { users: db.users.filter((u) => u.id !== user.id && u.username.toLowerCase().includes(q)).slice(0, 20).map(publicUser) };
  }
  if (route === "profile" && method === "PATCH") {
    const username = String(body.username || user.username).trim();
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) fail("Usernames must be 3–20 characters and use only letters, numbers, and underscores.");
    if (db.users.some((u) => u.id !== user.id && u.username.toLowerCase() === username.toLowerCase())) fail("That username is already taken in this browser.");
    user.username = username;
    if (body.avatarDataUrl) user.avatarUrl = body.avatarDataUrl;
    if (body.clearAvatar) user.avatarUrl = null;
    return ok({ user: publicUser(user) });
  }
  if (route === "attachments" && method === "POST") {
    const size = Number(body.size) || 0;
    if (!body.base64 || size < 1 || size > MAX_ATTACHMENT_BYTES) fail("Attachments must be between 1 byte and 4 MB.");
    const dataUrl = "data:" + (body.type || "application/octet-stream") + ";base64," + body.base64;
    const attachment = { id: id(), ownerId: user.id, name: String(body.name || "attachment").slice(0, 120), type: body.type || "application/octet-stream", size, dataUrl };
    db.attachments.push(attachment);
    return ok({ attachment: { id: attachment.id, name: attachment.name, type: attachment.type, size, url: dataUrl } });
  }
  if (route === "search" && method === "GET") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const channel = url.searchParams.get("channel") || "global";
    const peerId = url.searchParams.get("with");
    const groupId = url.searchParams.get("groupId");
    return { messages: getConversationMessages(channel, peerId, groupId).filter((m) => (m.text || "").toLowerCase().includes(q)).slice(-100).map((m) => messageFor(db, m, user.id)) };
  }
  if (route === "reactions" && method === "POST") {
    const message = db.messages.find((m) => m.id === body.messageId);
    if (!message) fail("Message not found.");
    const existing = db.reactions.find((r) => r.messageId === message.id && r.userId === user.id && r.emoji === body.emoji);
    if (existing) db.reactions = db.reactions.filter((r) => r !== existing);
    else db.reactions.push({ messageId: message.id, userId: user.id, emoji: body.emoji });
    return ok({ ok: true });
  }
  if (route === "pin" && method === "POST") {
    const message = db.messages.find((m) => m.id === body.messageId);
    if (!message) fail("Message not found.");
    message.pinned = body.pinned === true;
    return ok({ ok: true, pinned: message.pinned });
  }
  if (route === "edit" && method === "POST") {
    const message = db.messages.find((m) => m.id === body.messageId && m.senderId === user.id);
    if (!message) fail("You can only edit your own messages.");
    message.text = String(body.text || "").trim().slice(0, MAX_MESSAGE_LENGTH);
    message.editedAt = Date.now();
    return ok({ message: messageFor(db, message, user.id) });
  }
  if (route === "delete" && method === "POST") {
    const message = db.messages.find((m) => m.id === body.messageId && m.senderId === user.id);
    if (!message) fail("You can only delete your own messages.");
    db.messages = db.messages.filter((m) => m.id !== message.id);
    db.reactions = db.reactions.filter((r) => r.messageId !== message.id);
    return ok({ ok: true, messageId: message.id });
  }
  if (route === "mutes" && method === "GET") return { mutes: db.mutes.filter((m) => m.userId === user.id) };
  if (route === "mute" && method === "POST") {
    db.mutes = db.mutes.filter((m) => !(m.userId === user.id && m.channel === body.channel && m.peerId === (body.peerId || null) && m.groupId === (body.groupId || null)));
    if (body.muted) db.mutes.push({ userId: user.id, channel: body.channel, peerId: body.peerId || null, groupId: body.groupId || null });
    return ok({ ok: true, muted: Boolean(body.muted) });
  }
  if (route === "read" && method === "POST") {
    const channel = body.channel || "global";
    const state = db.readStates.find((r) => r.userId === user.id && r.channel === channel && r.peerId === (body.peerId || null) && r.groupId === (body.groupId || null));
    if (state) state.lastReadAt = Date.now();
    else db.readStates.push({ userId: user.id, channel, peerId: body.peerId || null, groupId: body.groupId || null, lastReadAt: Date.now() });
    return ok({ ok: true });
  }
  if (route === "unread" && method === "GET") return { unread: { global: 0, dms: {}, groups: {} } };
  if (route === "notifications" && method === "GET") return { notifications: [], cursor: Date.now() };
  if (route === "typing" && method === "GET") return { users: [] };
  if (route === "typing" && method === "POST") return { ok: true };
  if (route === "report" && method === "POST") {
    db.reports.push({ id: id(), messageId: body.messageId, reporterId: user.id, reason: body.reason || "Other", createdAt: Date.now() });
    return ok({ ok: true });
  }
  if (route.startsWith("attachments/") && method === "GET") {
    const attachment = db.attachments.find((a) => a.id === route.split("/")[1]);
    if (!attachment) fail("Attachment not found.");
    return { attachment: { id: attachment.id, name: attachment.name, type: attachment.type, size: attachment.size, url: attachment.dataUrl } };
  }
  fail("This Messages feature is not available in local-only mode.");
}
