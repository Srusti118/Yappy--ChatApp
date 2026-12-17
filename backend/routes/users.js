import express from 'express'
import auth from '../middleware/auth.js'
import validate from '../middleware/validate.js'
import * as userController from '../controllers/userController.js'

const router = express.Router()

router.use(auth)

router.get('/me', userController.getMe)
router.patch('/me', validate(userController.updateProfileSchema), userController.updateMe)
router.put('/me/public-key', validate(userController.updatePublicKeySchema), userController.updatePublicKey)
router.get('/', userController.listUsers)
router.get('/:userId', userController.getUserById)

export default router
