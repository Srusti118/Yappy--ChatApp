import mongoose from 'mongoose'

const attachmentSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, default: '' },
    name: { type: String, default: 'attachment' },
    mimeType: { type: String, default: 'application/octet-stream' },
    size: { type: Number, default: 0 },
    resourceType: { type: String, default: 'image' },
    duration: { type: Number, default: 0 },
    waveform: { type: [Number], default: [] },
  },
  { _id: false }
)

const reactionSchema = new mongoose.Schema(
  {
    emoji: { type: String, required: true },
    userId: { type: String, required: true },
    username: { type: String, default: '' },
  },
  { _id: false }
)

const receiptSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
)

const replyPreviewSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true },
    senderId: { type: String, default: '' },
    senderName: { type: String, default: '' },
    preview: { type: String, default: '' },
    ciphertext: { type: String, default: '' },
    iv: { type: String, default: '' },
    isEncrypted: { type: Boolean, default: false },
    senderPublicKeyJwk: { type: mongoose.Schema.Types.Mixed, default: null },
    type: { type: String, default: 'text' },
  },
  { _id: false }
)

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    clientMessageId: {
      type: String,
      index: true,
      default: '',
    },
    senderId: {
      type: String,
      required: true,
      index: true,
    },
    senderName: {
      type: String,
      default: '',
    },
    senderAvatar: {
      type: String,
      default: '',
    },
    type: {
      type: String,
      enum: ['text', 'image', 'video', 'audio', 'voice', 'file', 'system', 'call'],
      default: 'text',
    },
    isEncrypted: {
      type: Boolean,
      default: false,
    },
    ciphertext: {
      type: String,
      default: '',
    },
    iv: {
      type: String,
      default: '',
    },
    encryption: {
      algorithm: { type: String, default: '' },
      curve: { type: String, default: '' },
      keyVersion: { type: Number, default: 1 },
      senderPublicKeyJwk: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    // Stored only for unencrypted system/call/legacy events; blank for E2EE messages
    content: {
      type: String,
      default: '',
    },
    attachments: {
      type: [attachmentSchema],
      default: [],
    },
    replyTo: {
      type: replyPreviewSchema,
      default: null,
    },
    forwardedFrom: {
      messageId: { type: String, default: '' },
      senderName: { type: String, default: '' },
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    editedAt: {
      type: Date,
      default: null,
    },
    deletedForEveryone: {
      type: Boolean,
      default: false,
    },
    deletedFor: {
      type: [String],
      default: [],
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    deliveredTo: {
      type: [receiptSchema],
      default: [],
    },
    readBy: {
      type: [receiptSchema],
      default: [],
    },
    isPinned: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
)

messageSchema.index({ conversationId: 1, createdAt: -1 })

const Message = mongoose.model('Message', messageSchema)

export default Message
