import express from 'express'
import auth from '../middleware/auth.js'
import validate from '../middleware/validate.js'
import * as conversationController from '../controllers/conversationController.js'
import * as messageController from '../controllers/messageController.js'

const router = express.Router()

router.use(auth)

router.get('/', conversationController.listConversations)
router.post(
  '/direct',
  validate(conversationController.directConversationSchema),
  conversationController.getOrCreateDirectConversation
)
router.post(
  '/group',
  validate(conversationController.createGroupSchema),
  conversationController.createGroupConversation
)
router.get('/:id', conversationController.getConversationById)
router.delete('/:id', conversationController.deleteConversation)
router.patch(
  '/:id',
  validate(conversationController.updateGroupSchema),
  conversationController.updateGroupConversation
)
router.post(
  '/:id/members',
  validate(conversationController.addMembersSchema),
  conversationController.addGroupMembers
)
router.delete('/:id/members/:memberId', conversationController.removeGroupMember)
router.patch(
  '/:id/admins',
  validate(conversationController.toggleAdminSchema),
  conversationController.toggleGroupAdmin
)
router.post('/:conversationId/read', messageController.markAsRead)

export default router
