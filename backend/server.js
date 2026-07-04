const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const path = require('path');
const multer = require('multer');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config();
const fs = require('fs');

const app = express();

const PORT = process.env.PORT || 3000;

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*"
    }
});

// ======================
// MODELS
// ======================

const User = require('./models/User');
const Like = require('./models/Like');
const MatchRequest = require('./models/MatchRequest');
const Message = require('./models/Message');
const Post = require("./models/Post");
const Story = require("./models/Story");
const Notification = require("./models/Notification");
const PremiumRequest = require("./models/PremiumRequest");
const AdminFeed = require("./models/AdminFeed");
const Event = require("./models/Event");

const sendMail = require("./mailer");

// Middleware
app.use(cors());
app.use(express.json());

// Create uploads folder automatically
if (!fs.existsSync('./uploads')) {
    fs.mkdirSync('./uploads');
}

// Serve uploaded images
app.use('/uploads', express.static('uploads'));

// Multer Storage Configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/');
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

// MongoDB Connection
mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log('✅ MongoDB Connected'))
    .catch((err) => console.log('❌ MongoDB Error:', err));

// --- Auth Routes ---
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await User.findOne({ email });
        if (!user) return res.status(400).json({ success: false, message: 'User not found' });

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) return res.status(400).json({ success: false, message: 'Invalid password' });

        res.json({
            success: true,
            user: { id: user._id, fullName: user.fullName, email: user.email, membership: user.membership, verificationStatus: user.verificationStatus }
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.post('/api/auth/register', async (req, res) => {
    try {
        const { fullName, email, password, age, gender, country, whatsapp, occupation, bio } = req.body;
        const existingUser = await User.findOne({ email });
        if (existingUser) return res.status(400).json({ success: false, message: "Email already registered" });

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = await User.create({ fullName, email, password: hashedPassword, age, gender, country, whatsapp, occupation, bio });
        res.json({ success: true, message: "Registration successful", user });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// --- Profile Routes ---
app.get('/api/profile/:id', async (req, res) => {
    try {
        const user = await User.findById(req.params.id).select('-password');
        res.json(user);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.put('/api/profile/:id', async (req, res) => {
    try {
        const updatedUser = await User.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.json({ success: true, user: updatedUser });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.post('/api/profile/upload/:id', upload.single('photo'), async (req, res) => {
    try {
        const photo = "/uploads/" + req.file.filename;
        await User.findByIdAndUpdate(req.params.id, { profilePicture: photo });
        res.json({ success: true, photo });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// ======================
// CREATE POST WITH IMAGE
// ======================

app.post(

    "/api/posts/upload",

    upload.single("image"),

    async (req,res)=>{

        try{

            const {

                userId,

                text

            } = req.body;

            const image = req.file

                ? "/uploads/" + req.file.filename

                : "";

            const post = await Post.create({

                userId,

                text,

                image

            });

            res.json({

                success:true,

                post

            });

        }

        catch(err){

            res.status(500).json({

                success:false,

                message:err.message

            });

        }

    }

);

// --- Admin & Discovery Routes ---
app.get('/api/admin/users', async (req, res) => {
    try {
        const users = await User.find().select('-password');
        res.json(users);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.put('/api/admin/verify/:id', async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.params.id, { verificationStatus: 'Verified' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.put('/api/admin/premium/:id', async (req, res) => {
    try {
        await User.findByIdAndUpdate(req.params.id, { membership: 'Premium' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.get('/api/discover/:id', async (req, res) => {
    try {
        const users = await User.find({ _id: { $ne: req.params.id } }).select('-password');
        res.json(users);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// --- Match Routes ---
app.post('/api/match-request', async (req, res) => {
    try {
        const { senderId, receiverId } = req.body;

        // Prevent matching with yourself
        if (senderId === receiverId) {
            return res.json({
                success: false,
                message: "You can't match with yourself."
            });
        }

        // Prevent duplicate requests in BOTH directions (A->B or B->A)
        const existing = await MatchRequest.findOne({
            $or: [
                { senderId: senderId, receiverId: receiverId },
                { senderId: receiverId, receiverId: senderId }
            ]
        });

        if (existing) {
            return res.json({
                success: false,
                message: "❤️ A match request already exists between you two."
            });
        }

        // Create new request
        await MatchRequest.create({
            senderId,
            receiverId
        });

        // Fetch sender details and create a notification for the receiver
        const sender = await User.findById(senderId);

        await Notification.create({
            userId: receiverId,
            title: "❤️ New Match Request",
            message: `${sender.fullName} sent you a match request.`,
            type: "match"
        });

        res.json({
            success: true,
            message: "❤️ Match request sent successfully!"
        });
    } catch (err) {
        res.status(500).json({
            success: false,
            message: err.message
        });
    }
});

app.get('/api/my-matches/:userId', async (req, res) => {
    try {
        const matches = await MatchRequest.find({ $or: [{ senderId: req.params.userId }, { receiverId: req.params.userId }] });
        const results = [];
        for (const match of matches) {
            const sender = await User.findById(match.senderId).select("-password");
            const receiver = await User.findById(match.receiverId).select("-password");
            results.push({ _id: match._id, status: match.status, createdAt: match.createdAt, sender, receiver });
        }
        res.json(results);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.get('/api/admin/match-requests', async (req, res) => {
    try {
        const requests = await MatchRequest.find();
        const results = [];
        for (const request of requests) {
            const sender = await User.findById(request.senderId).select("-password");
            const receiver = await User.findById(request.receiverId).select("-password");
            results.push({ _id: request._id, sender, receiver, status: request.status, createdAt: request.createdAt });
        }
        res.json(results);
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.put('/api/admin/approve-match/:id', async (req, res) => {
    try {
        await MatchRequest.findByIdAndUpdate(req.params.id, { status: "Approved" });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.put('/api/admin/reject-match/:id', async (req, res) => {
    try {
        await MatchRequest.findByIdAndUpdate(req.params.id, { status: "Rejected" });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// ======================
// SEND MESSAGE
// ======================
app.post('/api/messages', async (req, res) => {
    try {
        const { senderId, receiverId, message } = req.body;

        // Check if a valid, approved match exists
        const approvedMatch = await MatchRequest.findOne({
            $or: [
                { senderId, receiverId, status: "Approved" },
                { senderId: receiverId, receiverId: senderId, status: "Approved" }
            ]
        });

        if (!approvedMatch) {
            return res.status(403).json({
                success: false,
                message: "Chat is locked. Please wait for the match to be approved."
            });
        }

        // Create and save the message
        const newMessage = await Message.create({ senderId, receiverId, message });

        // Emit to the receiver in real-time
        io.to(receiverId).emit("newMessage", newMessage);

        // Handle notification
        const sender = await User.findById(senderId);
        await Notification.create({
            userId: receiverId,
            senderId: senderId,
            targetId: senderId,
            title: "💬 New Message",
            message: `${sender ? sender.fullName : 'Someone'} sent you a message.`,
            type: "chat"
        });

        res.json({ success: true, message: newMessage });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// ======================
// GET CONVERSATION
// ======================

app.get('/api/messages/:user1/:user2', async (req, res) => {

    try {

        const { user1, user2 } = req.params;

        // Mark messages as seen
        await Message.updateMany(

            {
                senderId: user2,
                receiverId: user1,
                seen: false
            },

            {
                $set: {
                    seen: true
                }
            }

        );

        const messages = await Message.find({

            $or: [

                {
                    senderId: user1,
                    receiverId: user2
                },

                {
                    senderId: user2,
                    receiverId: user1
                }

            ]

        }).sort({

            createdAt: 1

        });

        res.json(messages);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ==========================
// Voice Upload
// ==========================

const voiceStorage = multer.diskStorage({

    destination:(req,file,cb)=>{

        cb(null,"uploads/voice/");

    },

    filename:(req,file,cb)=>{

        cb(

            null,

            Date.now()+"-"+file.originalname

        );

    }

});

const voiceUpload = multer({

    storage:voiceStorage

});

// ======================
// MARK MESSAGES AS SEEN
// ======================

app.put('/api/messages/seen', async (req, res) => {

    try {

        const {

            senderId,

            receiverId

        } = req.body;

        await Message.updateMany(

            {

                senderId,

                receiverId,

                seen: false

            },

            {

                seen: true

            }

        );

        res.json({

            success: true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// USER ONLINE STATUS
// ======================

app.put('/api/user/online/:id', async (req, res) => {

    try {

        await User.findByIdAndUpdate(

            req.params.id,

            {

                online: req.body.online,

                lastSeen: new Date()

            }

        );

        res.json({

            success: true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// GET USER STATUS
// ======================

app.get('/api/user/status/:id', async (req, res) => {

    try {

        const user = await User.findById(req.params.id);

        res.json({

            online: user.online,

            lastSeen: user.lastSeen

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// SEND IMAGE MESSAGE
// ======================
app.post('/api/messages/image', upload.single('image'), async (req, res) => {
    try {
        const { senderId, receiverId } = req.body;

        const approvedMatch = await MatchRequest.findOne({
            $or: [
                { senderId, receiverId, status: "Approved" },
                { senderId: receiverId, receiverId: senderId, status: "Approved" }
            ]
        });

        if (!approvedMatch) {
            return res.status(403).json({ success: false, message: "Chat locked." });
        }

        const image = "/uploads/" + req.file.filename;
        const newMessage = await Message.create({ senderId, receiverId, image, message: "" });

        const sender = await User.findById(senderId);
        await Notification.create({
            userId: receiverId,
            senderId: senderId,
            targetId: senderId,
            title: "📷 Image Received",
            message: `${sender ? sender.fullName : 'Someone'} sent you a photo.`,
            type: "chat"
        });

        res.json({ success: true, message: newMessage });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

app.post("/api/messages/voice", voiceUpload.single("voice"), async (req, res) => {

    try {

        const { senderId, receiverId } = req.body;

        const approvedMatch = await MatchRequest.findOne({

            $or: [

                { senderId, receiverId, status: "Approved" },

                {
                    senderId: receiverId,
                    receiverId: senderId,
                    status: "Approved"
                }

            ]

        });

        if (!approvedMatch) {

            return res.status(403).json({

                success: false,

                message: "Chat locked."

            });

        }

        const voice = "/uploads/voice/" + req.file.filename;

        const newMessage = await Message.create({

            senderId,

            receiverId,

            voice,

            type: "voice"

        });

        io.to(receiverId).emit("newMessage", newMessage);

        const sender = await User.findById(senderId);

        await Notification.create({

            userId: receiverId,

            senderId: senderId,

            targetId: senderId,

            title: "🎤 Voice Message",

            message: `${sender ? sender.fullName : "Someone"} sent you a voice note.`,

            type: "chat"

        });

        res.json({

            success: true,

            message: newMessage

        });

    }

    catch(err){

        console.log(err);

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// CREATE POST
// ======================

app.post("/api/posts", async (req, res) => {

    try{

        const {

            userId,

            text,

            image

        } = req.body;

        const post = await Post.create({

            userId,

            text,

            image

        });

        res.json({

            success:true,

            post

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// LOAD POSTS
// ======================

app.get("/api/posts", async (req, res) => {

    try{

        const posts = await Post.find()

        .sort({

            createdAt:-1

        });

        const result = [];

        for(const post of posts){

            const user = await User.findById(post.userId);

            result.push({

                ...post._doc,

                fullName:user?.fullName || "Unknown",

                profilePicture:user?.profilePicture || ""

            });

        }

        res.json(result);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// LIKE / UNLIKE POST
// ======================

app.put("/api/posts/like/:id", async (req, res) => {

    try{

        const { userId } = req.body;

        const post = await Post.findById(req.params.id);

        if(!post){

            return res.status(404).json({

                success:false,

                message:"Post not found"

            });

        }

        // Unlike

        if(post.likes.includes(userId)){

            post.likes = post.likes.filter(

                id => id !== userId

            );

        }

        // Like

        else{

            post.likes.push(userId);

            // Don't notify yourself

            if(post.userId !== userId){

                const sender = await User.findById(userId);

                await Notification.create({

                    userId: post.userId,

                    title:"❤️ New Like",

                    message:`${sender.fullName} liked your post.`,

                    type:"like"

                });

            }

        }

        await post.save();

        res.json({

            success:true,

            likes:post.likes.length

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// UPLOAD STORY
// ======================

app.post(

    "/api/stories/upload",

    upload.single("image"),

    async (req,res)=>{

        try{

            const {

                userId,

                caption

            } = req.body;

            const image = req.file

                ? "/uploads/" + req.file.filename

                : "";

            const story = await Story.create({

                userId,

                image,

                caption

            });

            res.json({

                success:true,

                story

            });

        }

        catch(err){

            res.status(500).json({

                success:false,

                message:err.message

            });

        }

    }

);

// ======================
// GET STORIES
// ======================

app.get("/api/stories", async(req,res)=>{

    try{

        const stories = await Story.find()

        .sort({

            createdAt:-1

        });

        const result = [];

        for(const story of stories){

            const user = await User.findById(story.userId);

            if(user){

                result.push({

                    ...story.toObject(),

                    fullName:user.fullName,

                    profilePicture:user.profilePicture

                });

            }

        }

        res.json(result);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ===========================
// GET USER NOTIFICATIONS
// ===========================

app.get("/api/notifications/:userId", async (req,res)=>{

    try{

        const notifications = await Notification.find({

            userId:req.params.userId

        })

        .sort({

            createdAt:-1

        });

        res.json(notifications);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ===========================
// UNREAD COUNT
// ===========================

app.get("/api/notifications/count/:userId", async(req,res)=>{

    try{

        const count = await Notification.countDocuments({

            userId:req.params.userId,

            read:false

        });

        res.json({

            count

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ===========================
// MARK READ
// ===========================

app.put("/api/notifications/read/:userId", async(req,res)=>{

    try{

        await Notification.updateMany(

            {

                userId:req.params.userId,

                read:false

            },

            {

                read:true

            }

        );

        res.json({

            success:true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

app.put("/api/notifications/read/:id", async(req,res)=>{

    try{

        await Notification.findByIdAndUpdate(

            req.params.id,

            {

                read:true

            }

        );

        res.json({

            success:true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ==========================
// REACT TO MESSAGE
// ==========================

app.post("/api/messages/reaction", async (req, res) => {

    try{

        const {

            messageId,

            reaction,

            userId

        } = req.body;

        const message = await Message.findById(messageId);

        if(!message){

            return res.json({

                success:false,

                message:"Message not found."

            });

        }

        message.reaction = reaction;

        message.reactionBy = userId;

        await message.save();

        res.json({

            success:true

        });

    }

    catch(err){

        console.log(err);

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// CHAT LIST
// ======================

app.get("/api/messages-list/:userId", async (req,res)=>{

    try{

        const userId=req.params.userId;

        const messages=await Message.find({

            $or:[

                {senderId:userId},

                {receiverId:userId}

            ]

        })

        .sort({createdAt:-1});

        const conversations=[];

        const added=new Set();

        for(const msg of messages){

            const otherUserId=

                msg.senderId==userId

                ? msg.receiverId

                : msg.senderId;

            if(added.has(otherUserId.toString())) continue;

            added.add(otherUserId.toString());

            const user=await User.findById(otherUserId);

            if(!user) continue;

            const unreadCount=

            await Message.countDocuments({

                senderId:otherUserId,

                receiverId:userId,

                seen:false

            });

            conversations.push({

                _id:user._id,

                fullName:user.fullName,

                profilePicture:user.profilePicture,

                online:false,

                lastMessage:msg.message || "📷 Photo",

                time:msg.createdAt,

                unread:unreadCount,

                seen:msg.seen

            });

        }

        res.json(conversations);

    }

    catch(err){

        console.log(err);

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ===============================
// LIKE A USER
// ===============================
app.post('/api/like', async (req, res) => {

    try {

        const { fromUser, toUser } = req.body;

        const existingLike = await Like.findOne({
            fromUser,
            toUser
        });

        if (existingLike) {
            return res.json({
                success: true,
                message: "Already liked"
            });
        }

        const like = new Like({
            fromUser,
            toUser
        });

        await like.save();

        res.json({
            success: true,
            message: "Like saved"
        });

    } catch (err) {

        res.status(500).json({
            success: false,
            message: err.message
        });

    }

});

// ===============================
// VIEW ALL LIKES (Testing)
// ===============================
app.get('/api/likes', async (req, res) => {

    try {

        const likes = await Like.find();

        res.json(likes);

    } catch (err) {

        res.status(500).json({
            success: false,
            message: err.message
        });

    }

});

app.post("/api/premium-request", async(req,res)=>{

    try{

        const {

            userId,

            paymentMethod

        } = req.body;

        await PremiumRequest.create({

            userId,

            paymentMethod

        });

        res.json({

            success:true,

            message:"Request sent."

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================
// COMMENT ON POST
// ======================

app.post("/api/posts/comment/:id", async(req,res)=>{

    try{

        const {

            userId,

            text

        } = req.body;

        const user = await User.findById(userId);

        const post = await Post.findById(req.params.id);

        if(!post){

            return res.status(404).json({

                success:false,

                message:"Post not found"

            });

        }

        post.comments.push({

            userId,

            fullName:user.fullName,

            profilePicture:user.profilePicture,

            text

        });

        await post.save();

        res.json({

            success:true,

            comments:post.comments

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ===============================
// GET PREMIUM REQUESTS
// ===============================

app.get("/api/admin/premium-requests", async(req,res)=>{

    try{

        const requests = await PremiumRequest.find()
        .sort({createdAt:-1});

        const results = [];

        for(const request of requests){

            const user = await User.findById(request.userId)
            .select("-password");

            if(user){

                results.push({

                    _id:request._id,

                    status:request.status,

                    paymentMethod:request.paymentMethod,

                    createdAt:request.createdAt,

                    user

                });

            }

        }

        res.json(results);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ===============================
// APPROVE PREMIUM REQUEST
// ===============================

app.put("/api/admin/premium-request/:id", async(req,res)=>{

    try{

        const request = await PremiumRequest.findById(req.params.id);

        if(!request){

            return res.status(404).json({

                success:false,

                message:"Request not found"

            });

        }

        await User.findByIdAndUpdate(

            request.userId,

            {

                membership:"Premium"

            }

        );

        request.status = "Approved";

        await request.save();

        res.json({

            success:true,

            message:"Premium activated."

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================================
// CREATE PREMIUM REQUEST
// ======================================

app.post("/api/premium-request", async(req,res)=>{

    try{

        const{

            userId,

            paymentMethod

        }=req.body;

        const request=

        new PremiumRequest({

            user:userId,

            paymentMethod

        });

        await request.save();

        res.json({

            success:true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ===============================
// SEND PASSWORD RESET CODE
// ===============================

app.post("/api/auth/send-reset-code", async (req, res) => {

    try {

        const { email } = req.body;

        const user = await User.findOne({ email });

        if (!user) {

            return res.status(404).json({
                success: false,
                message: "Email not found."
            });

        }

        const code = Math.floor(100000 + Math.random() * 900000).toString();

        user.resetCode = code;

        user.resetCodeExpiry = Date.now() + 10 * 60 * 1000;

        await user.save();

        await sendMail(

            email,

            "Password Reset Code",

            `
            <div style="font-family:Segoe UI;padding:20px;">
                <h2>Global Matchmaking Pro</h2>

                <p>Hello ${user.fullName},</p>

                <p>Your password reset code is:</p>

                <h1 style="
                    letter-spacing:8px;
                    color:#ff4d6d;
                ">
                    ${code}
                </h1>

                <p>This code expires in 10 minutes.</p>

                <p>If you didn't request this, ignore this email.</p>
            </div>
            `

        );

        res.json({

            success: true,

            message: "Verification code sent."

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================================
// VERIFY PASSWORD RESET CODE
// ======================================

app.post("/api/auth/verify-reset-code", async (req, res) => {

    try {

        const { email, code } = req.body;

        const user = await User.findOne({ email });

        if (!user) {

            return res.status(404).json({
                success: false,
                message: "User not found."
            });

        }

        if (!user.resetCode || user.resetCode !== code) {

            return res.status(400).json({
                success: false,
                message: "Invalid verification code."
            });

        }

        if (!user.resetCodeExpiry || user.resetCodeExpiry < new Date()) {

            return res.status(400).json({
                success: false,
                message: "Verification code has expired."
            });

        }

        res.json({
            success: true,
            message: "Code verified."
        });

    }

    catch (err) {

        console.log(err);

        res.status(500).json({
            success: false,
            message: "Server error."
        });

    }

});

// ======================================
// RESET PASSWORD
// ======================================

app.post("/api/auth/reset-password", async (req, res) => {

    try{

        const { email, password } = req.body;

        const user = await User.findOne({ email });

        if(!user){

            return res.status(404).json({
                success:false,
                message:"User not found."
            });

        }

        const hashedPassword = await bcrypt.hash(password,10);

        user.password = hashedPassword;

        user.resetCode = "";

        user.resetCodeExpiry = null;

        await user.save();

        res.json({

            success:true,

            message:"Password updated successfully."

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:"Server error."

        });

    }

});

// ======================================
// ADMIN FEED
// ======================================

// CREATE ANNOUNCEMENT
app.post(
"/api/admin/feed",
upload.single("image"),
async(req,res)=>{

    try{

        const feed = new AdminFeed({

            text:req.body.text || "",

            image:req.file
            ? "/uploads/"+req.file.filename
            : ""

        });

        await feed.save();

        res.json({

            success:true,

            message:"Announcement Created"

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// GET ALL ANNOUNCEMENTS
app.get(
"/api/admin/feed",
async(req,res)=>{

    try{

        const posts = await AdminFeed

        .find()

        .sort({

            createdAt:-1

        });

        res.json(posts);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// DELETE ANNOUNCEMENT
app.delete(
"/api/admin/feed/:id",
async(req,res)=>{

    try{

        await AdminFeed.findByIdAndDelete(

            req.params.id

        );

        res.json({

            success:true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================================
// GET PREMIUM REQUESTS
// ======================================

app.get("/api/admin/premium-requests", async(req,res)=>{

    try{

        const requests=

        await PremiumRequest

        .find()

        .populate(

            "user",

            "fullName email membership"

        )

        .sort({

            createdAt:-1

        });

        res.json(requests);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================================
// APPROVE PREMIUM REQUEST
// ======================================

app.put("/api/admin/approve-premium/:id", async(req,res)=>{

    try{

        const request=

        await PremiumRequest.findById(

            req.params.id

        );

        if(!request){

            return res.status(404).json({

                success:false,

                message:"Request not found"

            });

        }

        await User.findByIdAndUpdate(

            request.user,

            {

                membership:"VIP"

            }

        );

        request.status="Approved";

        await request.save();

        res.json({

            success:true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================================
// EVENTS
// ======================================

// CREATE EVENT
app.post(

"/api/events",

upload.single("image"),

async(req,res)=>{

    try{

        const event = new Event({

            title:req.body.title,

            location:req.body.location,

            date:req.body.date,

            description:req.body.description,

            image:req.file

                ? "/uploads/"+req.file.filename

                : ""

        });

        await event.save();

        res.json({

            success:true,

            event

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// GET EVENTS
app.get("/api/events", async(req,res)=>{

    try{

        const events = await Event.find()

        .sort({

            date:1

        });

        res.json(events);

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// DELETE EVENT
app.delete("/api/events/:id", async(req,res)=>{

    try{

        await Event.findByIdAndDelete(

            req.params.id

        );

        res.json({

            success:true

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

// ======================================
// DELETE ACCOUNT
// ======================================

app.delete("/api/delete-account/:id", async(req,res)=>{

    try{

        const userId=req.params.id;

        await Message.deleteMany({

            $or:[

                {senderId:userId},

                {receiverId:userId}

            ]

        });

        await MatchRequest.deleteMany({

            $or:[

                {senderId:userId},

                {receiverId:userId}

            ]

        });

        await Story.deleteMany({

            userId:userId

        });

        await Post.deleteMany({

            userId:userId

        });

        await Notification.deleteMany({

            userId:userId

        });

        await PremiumRequest.deleteMany({

            user:userId

        });

        await Like.deleteMany({

            $or:[

                {fromUser:userId},

                {toUser:userId}

            ]

        });

        await User.findByIdAndDelete(userId);

        res.json({

            success:true,

            message:"Account deleted."

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

app.delete('/api/admin/post/:id', async (req, res) => {
    try {
        const { id } = req.params;
        
        // Find the post and delete it from the database
        const result = await Post.findByIdAndDelete(id);
        
        if (!result) {
            return res.status(404).json({ success: false, message: "Post not found" });
        }
        
        res.json({ success: true, message: "Post deleted successfully" });
    } catch (err) {
        console.error("Delete error:", err);
        res.status(500).json({ success: false, message: "Internal server error" });
    }
});

// ===============================
// ACTIVATE VIP
// ===============================

app.post("/api/vip/activate", async (req, res) => {

    try {

        const { userId, plan } = req.body;

        const user = await User.findById(userId);

        if (!user) {

            return res.status(404).json({
                success: false,
                message: "User not found"
            });

        }

        const start = new Date();

        const expiry = new Date();

        // Default = 30 days
        expiry.setDate(expiry.getDate() + 30);

        user.vip = {
            active: true,
            plan: plan || "Gold",
            startedAt: start,
            expiresAt: expiry
        };

        user.membership = "VIP";

        await user.save();

        res.json({
            success: true,
            message: "VIP activated successfully.",
            vip: user.vip
        });

    } catch (err) {

        console.log(err);

        res.status(500).json({
            success: false,
            message: err.message
        });

    }

});

// ===============================
// GET VIP STATUS
// ===============================

app.get("/api/vip/:userId", async (req, res) => {

    try {

        const user = await User.findById(req.params.userId);

        if (!user) {

            return res.status(404).json({
                success: false
            });

        }

        res.json({
            success: true,
            vip: user.vip,
            membership: user.membership
        });

    } catch (err) {

        res.status(500).json({
            success: false,
            message: err.message
        });

    }

});

// ===============================
// GENERATE GLOBAL PASSPORT
// ===============================

app.post("/api/passport/generate", async (req, res) => {

    try {

        const { userId } = req.body;

        const user = await User.findById(userId);

        if (!user) {

            return res.status(404).json({
                success: false,
                message: "User not found"
            });

        }

        // Already has a passport
        if (user.passportNumber && user.passportNumber !== "") {

            return res.json({
                success: true,
                passportNumber: user.passportNumber
            });

        }

        const passportNumber =
            "GC-" +
            new Date().getFullYear() +
            "-" +
            Math.random().toString().slice(2,8);

        user.passportNumber = passportNumber;
        user.passportIssuedAt = new Date();

        await user.save();

        res.json({

            success:true,

            passportNumber

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

io.on("connection", (socket) => {
    console.log("🟢 User Connected:", socket.id);

    socket.on("join", (userId) => {
        socket.join(userId);
    });

    // Real-time typing indicators
    socket.on("typing", (data) => {
        io.to(data.receiverId).emit("typing", {
            senderId: data.senderId
        });
    });

    socket.on("stopTyping", (data) => {
        io.to(data.receiverId).emit("stopTyping", {
            senderId: data.senderId
        });
    });

    socket.on("disconnect", () => {
        console.log("🔴 User Disconnected");
    });
});

// ===============================
// VERIFY PASSPORT
// ===============================

app.get("/api/passport/:passportNumber", async (req, res) => {

    try {

        const user = await User.findOne({

            passportNumber: req.params.passportNumber

        });

        if (!user) {

            return res.status(404).json({

                success: false,
                message: "Passport not found"

            });

        }

        res.json({

            success: true,

            fullName: user.fullName,

            country: user.country,

            membership: user.membership,

            verificationStatus: user.verificationStatus,

            passportNumber: user.passportNumber,

            profilePicture: user.profilePicture,

            createdAt: user.createdAt

        });

    }

    catch(err){

        res.status(500).json({

            success:false,

            message:err.message

        });

    }

});

app.post(

"/api/upload-voice",

voiceUpload.single("voice"),

(req,res)=>{

    res.json({

        success:true,

        url:"/uploads/voice/"+req.file.filename

    });

});

server.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
});