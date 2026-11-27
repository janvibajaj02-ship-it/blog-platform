const Comment = require('../models/Comment');

async function deleteCommentTree(commentId) {
  const ids = [commentId];
  const visited = new Set([commentId.toString()]);
  let parents = [commentId];
  while (parents.length) {
    const children = await Comment.find({ parentComment: { $in: parents } }).select('_id');
    parents = children.map(comment => comment._id).filter(id => !visited.has(id.toString()));
    parents.forEach(id => visited.add(id.toString()));
    ids.push(...parents);
  }
  await Comment.deleteMany({ _id: { $in: ids } });
}

module.exports = deleteCommentTree;
