import mongoose from 'mongoose'

const encryptedGroupKeySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    wrappedKey: { type: String, required: true },
    iv: { type: String, required: true },
    senderPublicKeyJwk: { type: mongoose.Schema.Types.Mixed, required: true },
    keyVersion: { type: Number, default: 1 },
  },
  { _id: false }
)

const pinnedMessageSchema = new mongoose.Schema(
  {
    messageId: { type: String, required: true },
    pinnedBy: { type: String, required: true },
    pinnedAt: { type: Date, default: Date.now },
  },
  { _id: false }
)

const lastMessageSchema = new mongoose.Schema(
  {
    messageId: { type: String, default: '' },
    senderId: { type: String, default: '' },
    senderName: { type: String, default: '' },
    preview: { type: String, default: '' },
    ciphertext: { type: String, default: '' },
    iv: { type: String, default: '' },
    isEncrypted: { type: Boolean, default: false },
    senderPublicKeyJwk: { type: mongoose.Schema.Types.Mixed, default: null },
    type: { type: String, default: 'text' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
)

const conversationSchema = new mongoose.Schema(
  {
    isGroup: {
      type: Boolean,
      default: false,
      index: true,
    },
    directKey: {
      type: String,
      unique: true,
      sparse: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      maxlength: 240,
      default: '',
    },
    avatar: {
      type: String,
      default: '',
    },
    members: {
      type: [String],
      required: true,
      index: true,
    },
    admins: {
      type: [String],
      default: [],
    },
    createdBy: {
      type: String,
      required: true,
    },
    lastMessage: {
      type: lastMessageSchema,
      default: null,
    },
    unreadCounts: {
      type: Map,
      of: Number,
      default: {},
    },
    pinnedMessages: {
      type: [pinnedMessageSchema],
      default: [],
    },
    encryptedGroupKeys: {
      type: [encryptedGroupKeySchema],
      default: [],
    },
    keyVersion: {
      type: Number,
      default: 1,
    },
  },
  {
    timestamps: true,
  }
)

conversationSchema.index({ members: 1, updatedAt: -1 })

const Conversation = mongoose.model('Conversation', conversationSchema)

export default Conversation
