const express = require('express');
const router = express.Router();
const validateRequest = require('../../middlewares/validate.middleware');
const {
  closureIdParamRules,
  listClosuresQueryRules,
  createClosureRules,
} = require('../../validators/closure.validator');
const {
  listClosures,
  createClosure,
  deleteClosure,
} = require('../../controllers/admin/closure.controller');

router.get('/', listClosuresQueryRules, validateRequest, listClosures);
router.post('/', createClosureRules, validateRequest, createClosure);
router.delete('/:id', closureIdParamRules, validateRequest, deleteClosure);

module.exports = router;
