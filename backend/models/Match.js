import mongoose from 'mongoose';

const matchSchema = new mongoose.Schema({

    senderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },

    receiverId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },

    status: {
        type: String,
        default: 'Pending'
    }

});

export default mongoose.model(
    'Match',
    matchSchema
);