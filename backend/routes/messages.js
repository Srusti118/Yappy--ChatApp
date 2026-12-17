import express from 'express'
import auth from '../middleware/auth.js'
import validate from '../middleware/validate.js'
import * as messageController from '../controllers/messageController.js'

const router = express.Router()

router.use(auth)

router.get('/:conversationId', messageController.getMessages)
router.post(
  '/:conversationId',
  validate(messageController.sendMessageSchema),
  messageController.sendMessage
)
router.patch(
  '/:messageId',
  validate(messageController.editMessageSchema),
  messageController.editMessage
)
router.delete('/:messageId', messageController.deleteMessage)
router.post(
  '/:messageId/react',
  validate(messageController.reactionSchema),
  messageController.reactToMessage
)
router.post('/:messageId/pin', messageController.pinMessage)

export default router
