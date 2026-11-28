/**
 * AirGuard AI - Community Page Controller
 */

document.addEventListener('DOMContentLoaded', async () => {
  // Modal Post Submit
  const postForm = document.getElementById('post-form');
  if (postForm) {
    postForm.addEventListener('submit', handleCreatePost);
  }

  // Load posts, challenges, and leaderboard in parallel
  await Promise.all([
    loadPosts(),
    loadChallenges(),
    loadLeaderboard()
  ]);
});

// Load Community Posts
async function loadPosts() {
  const container = document.getElementById('posts-container');
  try {
    const res = await AirGuardAPI.getPosts(1);
    if (res.success) {
      document.getElementById('posts-count-label').textContent = `${res.total} Community Posts`;

      if (res.posts.length > 0) {
        container.innerHTML = res.posts.map(post => {
          const d = new Date(post.createdAt);
          const userId = Auth.getUser()?.id;
          const userLiked = Auth.isLoggedIn() && Array.isArray(post.likes)
            && post.likes.some((id) => String(id) === String(userId));
          return `
            <div class="card-custom p-4 mb-3 shadow-sm">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <div class="d-flex align-items-center gap-2">
                  <div class="rounded-circle p-2 bg-light border text-success">
                    <i class="fa-solid fa-user"></i>
                  </div>
                  <div>
                    <strong class="d-block text-dark small">${escapeHtml(post.authorName)}</strong>
                    <span class="small text-muted">${escapeHtml(post.authorCity)} &bull; ${d.toLocaleDateString()}</span>
                  </div>
                </div>
                <span class="badge bg-light text-success border small">${escapeHtml(post.category)}</span>
              </div>

              <h6 class="fw-bold text-dark mt-2">${escapeHtml(post.title)}</h6>
              <p class="small text-muted mb-3">${escapeHtml(post.content)}</p>

              <div class="d-flex align-items-center justify-content-between border-top pt-2">
                <button type="button" class="btn btn-sm ${userLiked ? 'btn-success text-white' : 'btn-outline-secondary'}" data-post-id="${escapeHtml(post._id)}" aria-pressed="${userLiked}">
                  <i class="fa-solid fa-heart me-1" aria-hidden="true"></i> <span>${Number(post.likesCount) || 0}</span> Helpful
                </button>
                <span class="small text-muted"><i class="fa-solid fa-shield-check text-success me-1"></i> Moderated post</span>
              </div>
            </div>
          `;
        }).join('');
        container.querySelectorAll('[data-post-id]').forEach((button) => {
          button.addEventListener('click', () => likePost(button.dataset.postId, button));
        });
      } else {
        container.innerHTML = `
          <div class="card-custom p-5 text-center text-muted">
            <i class="fa-solid fa-comments fs-2 text-muted mb-2"></i>
            <h6>No Community Posts Yet</h6>
            <p class="small mb-3">Be the first to share a clean air tip or smog advisory with the community!</p>
            <button class="btn btn-sm btn-emerald" data-bs-toggle="modal" data-bs-target="#newPostModal">Share First Post</button>
          </div>
        `;
      }
    }
  } catch (err) {
    container.innerHTML = `<div class="alert alert-danger">Failed to load community feed.</div>`;
  }
}

// Load Challenges
async function loadChallenges() {
  const container = document.getElementById('challenges-container');
  try {
    const res = await AirGuardAPI.getChallenges();
    if (res.success && res.challenges) {
      container.innerHTML = res.challenges.map(ch => `
        <div class="p-3 rounded-3 bg-light border">
          <div class="d-flex justify-content-between align-items-center mb-1">
            <strong class="small text-dark">${escapeHtml(ch.title)}</strong>
            <span class="badge bg-success-subtle text-success small">${escapeHtml(ch.badge)}</span>
          </div>
          <p class="small text-muted mb-2">${escapeHtml(ch.description)}</p>
          <div class="d-flex justify-content-between align-items-center small text-muted">
            <span><i class="fa-solid fa-users me-1"></i> ${ch.participantsCount} participants</span>
            <span class="fw-bold text-success">${ch.targetKgSaved} kg target</span>
          </div>
        </div>
      `).join('');
    }
  } catch (e) {
    console.warn('Failed to load challenges:', e);
  }
}

// Load Leaderboard
async function loadLeaderboard() {
  const list = document.getElementById('leaderboard-list');
  try {
    const res = await AirGuardAPI.getLeaderboard();
    if (res.success && res.leaderboard && res.leaderboard.length > 0) {
      list.innerHTML = res.leaderboard.map(item => `
        <div class="list-group-item px-0 py-2 border-0 d-flex align-items-center justify-content-between">
          <div class="d-flex align-items-center gap-2">
            <span class="badge ${item.rank === 1 ? 'bg-warning text-dark' : item.rank === 2 ? 'bg-secondary' : 'bg-light text-dark'} rounded-circle" style="width: 24px;">${item.rank}</span>
            <div>
              <strong class="d-block text-dark small">${escapeHtml(item.name)}</strong>
              <span class="text-muted" style="font-size: 0.75rem;">${escapeHtml(item.city)} &bull; ${item.actionsCount} actions</span>
            </div>
          </div>
          <div class="text-end">
            <strong class="text-success small d-block">${item.totalPoints} pts</strong>
            <span class="text-muted" style="font-size: 0.75rem;">${item.totalSavedCo2Kg} kg CO2</span>
          </div>
        </div>
      `).join('');
    } else {
      list.innerHTML = `<div class="text-center py-3 text-muted small">No leaderboard entries yet. Log an eco action to claim first place!</div>`;
    }
  } catch (e) {
    list.innerHTML = `<div class="text-danger small">Leaderboard unavailable.</div>`;
  }
}

// Handle Create Post
async function handleCreatePost(e) {
  e.preventDefault();

  if (!Auth.isLoggedIn()) {
    showToast('Please log in to submit a community post.', 'warning');
    const modalEl = document.getElementById('newPostModal');
    const modal = bootstrap.Modal.getInstance(modalEl);
    if (modal) modal.hide();
    window.location.href = '/login.html?redirect=/community.html';
    return;
  }

  const category = document.getElementById('postCategory').value;
  const title = document.getElementById('postTitle').value.trim();
  const content = document.getElementById('postContent').value.trim();
  const alertBox = document.getElementById('post-modal-alert');
  const btn = document.getElementById('btn-submit-post');

  alertBox.classList.add('d-none');
  btn.disabled = true;
  btn.textContent = 'Publishing...';

  try {
    const res = await AirGuardAPI.createPost({ category, title, content });
    if (res.success) {
      showToast('Community post published successfully!', 'success');
      
      const modalEl = document.getElementById('newPostModal');
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();

      document.getElementById('post-form').reset();
      await loadPosts();
    } else {
      alertBox.textContent = res.error || 'Failed to submit post';
      alertBox.classList.remove('d-none');
    }
  } catch (err) {
    alertBox.textContent = 'Network error while submitting post.';
    alertBox.classList.remove('d-none');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Publish Post';
  }
}

// Like Post
async function likePost(id, btn) {
  if (!Auth.isLoggedIn()) {
    showToast('Please log in to upvote community contributions.', 'warning');
    return;
  }

  try {
    const res = await AirGuardAPI.likePost(id);
    if (res.success) {
      btn.querySelector('span').textContent = res.likesCount;
      btn.className = `btn btn-sm ${res.liked ? 'btn-success text-white' : 'btn-outline-secondary'}`;
      btn.setAttribute('aria-pressed', String(Boolean(res.liked)));
    }
  } catch (e) {
    showToast('Unable to update like', 'error');
  }
}
