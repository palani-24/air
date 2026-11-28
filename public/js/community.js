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

function renderRetryableError(container, message, retryLabel, retryFn) {
  if (!container) return;
  container.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'alert alert-danger d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2';
  wrap.setAttribute('role', 'alert');
  const text = document.createElement('div');
  text.textContent = String(message || 'Something went wrong.');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-sm btn-outline-danger';
  btn.textContent = retryLabel;
  btn.addEventListener('click', retryFn);
  wrap.append(text, btn);
  container.appendChild(wrap);
}

// Load Community Posts
async function loadPosts() {
  const container = document.getElementById('posts-container');
  try {
    const res = await AirGuardAPI.getPosts(1);
    if (res.success) {
      const total = Number(res.total);
      document.getElementById('posts-count-label').textContent = `${Number.isFinite(total) ? total : 0} Community Posts`;

      if (Array.isArray(res.posts) && res.posts.length > 0) {
        container.innerHTML = res.posts.map(post => {
          const d = new Date(post.createdAt);
          const dateLabel = Number.isNaN(d.getTime()) ? 'Unknown date' : d.toLocaleDateString();
          const userId = Auth.getUser()?.id;
          const userLiked = Auth.isLoggedIn() && Array.isArray(post.likes)
            && post.likes.some((id) => String(id) === String(userId));
          const likesCount = Number(post.likesCount);
          return `
            <div class="card-custom p-4 mb-3 shadow-sm">
              <div class="d-flex justify-content-between align-items-center mb-2">
                <div class="d-flex align-items-center gap-2">
                  <div class="rounded-circle p-2 bg-light border text-success">
                    <i class="fa-solid fa-user" aria-hidden="true"></i>
                  </div>
                  <div>
                    <strong class="d-block text-dark small">${escapeHtml(post.authorName)}</strong>
                    <span class="small text-muted">${escapeHtml(post.authorCity)} &bull; ${escapeHtml(dateLabel)}</span>
                  </div>
                </div>
                <span class="badge bg-light text-success border small">${escapeHtml(post.category)}</span>
              </div>

              <h6 class="fw-bold text-dark mt-2">${escapeHtml(post.title)}</h6>
              <p class="small text-muted mb-3">${escapeHtml(post.content)}</p>

              <div class="d-flex align-items-center justify-content-between border-top pt-2">
                <button type="button" class="btn btn-sm ${userLiked ? 'btn-success text-white' : 'btn-outline-secondary'}" data-post-id="${escapeHtml(post._id)}" aria-pressed="${userLiked ? 'true' : 'false'}">
                  <i class="fa-solid fa-heart me-1" aria-hidden="true"></i> <span>${escapeHtml(String(Number.isFinite(likesCount) ? likesCount : 0))}</span> Helpful
                </button>
                <span class="small text-muted"><i class="fa-solid fa-shield-check text-success me-1" aria-hidden="true"></i> Moderated post</span>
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
            <i class="fa-solid fa-comments fs-2 text-muted mb-2" aria-hidden="true"></i>
            <h6>No Community Posts Yet</h6>
            <p class="small mb-3">Be the first to share a clean air tip or smog advisory with the community!</p>
            <button type="button" class="btn btn-sm btn-emerald" data-bs-toggle="modal" data-bs-target="#newPostModal">Share First Post</button>
          </div>
        `;
      }
    } else {
      renderRetryableError(container, res.error || 'Failed to load community feed.', 'Retry', loadPosts);
    }
  } catch (err) {
    renderRetryableError(container, 'Failed to load community feed.', 'Retry', loadPosts);
  }
}

// Load Challenges
async function loadChallenges() {
  const container = document.getElementById('challenges-container');
  try {
    const res = await AirGuardAPI.getChallenges();
    if (res.success && Array.isArray(res.challenges)) {
      container.innerHTML = res.challenges.map(ch => `
        <div class="p-3 rounded-3 bg-light border">
          <div class="d-flex justify-content-between align-items-center mb-1">
            <strong class="small text-dark">${escapeHtml(ch.title)}</strong>
            <span class="badge bg-success-subtle text-success small">${escapeHtml(ch.badge)}</span>
          </div>
          <p class="small text-muted mb-2">${escapeHtml(ch.description)}</p>
          <div class="d-flex justify-content-between align-items-center small text-muted">
            <span><i class="fa-solid fa-users me-1" aria-hidden="true"></i> ${escapeHtml(String(Number(ch.participantsCount) || 0))} participants</span>
            <span class="fw-bold text-success">${escapeHtml(String(Number(ch.targetKgSaved) || 0))} kg target</span>
          </div>
        </div>
      `).join('');
    } else {
      renderRetryableError(container, res.error || 'Challenges could not be loaded.', 'Retry', loadChallenges);
    }
  } catch (e) {
    renderRetryableError(container, 'Challenges could not be loaded.', 'Retry', loadChallenges);
  }
}

// Load Leaderboard
async function loadLeaderboard() {
  const list = document.getElementById('leaderboard-list');
  try {
    const res = await AirGuardAPI.getLeaderboard();
    if (res.success && Array.isArray(res.leaderboard) && res.leaderboard.length > 0) {
      list.innerHTML = res.leaderboard.map(item => {
        const rank = Number(item.rank);
        const points = Number(item.totalPoints);
        const co2 = Number(item.totalSavedCo2Kg);
        const actions = Number(item.actionsCount);
        const rankBadge = rank === 1 ? 'bg-warning text-dark' : rank === 2 ? 'bg-secondary' : 'bg-light text-dark';
        return `
          <div class="list-group-item px-0 py-2 border-0 d-flex align-items-center justify-content-between">
            <div class="d-flex align-items-center gap-2">
              <span class="badge ${rankBadge} rounded-circle" style="width: 24px;">${escapeHtml(String(Number.isFinite(rank) ? rank : '--'))}</span>
              <div>
                <strong class="d-block text-dark small">${escapeHtml(item.name)}</strong>
                <span class="text-muted" style="font-size: 0.75rem;">${escapeHtml(item.city)} &bull; ${escapeHtml(String(Number.isFinite(actions) ? actions : 0))} actions</span>
              </div>
            </div>
            <div class="text-end">
              <strong class="text-success small d-block">${escapeHtml(String(Number.isFinite(points) ? points : 0))} pts</strong>
              <span class="text-muted" style="font-size: 0.75rem;">${escapeHtml((Number.isFinite(co2) ? co2 : 0).toFixed(1))} kg CO2</span>
            </div>
          </div>
        `;
      }).join('');
    } else if (res.success) {
      list.innerHTML = `<div class="text-center py-3 text-muted small">No leaderboard entries yet. Log an eco action to claim first place!</div>`;
    } else {
      renderRetryableError(list, res.error || 'Leaderboard unavailable.', 'Retry', loadLeaderboard);
    }
  } catch (e) {
    renderRetryableError(list, 'Leaderboard unavailable.', 'Retry', loadLeaderboard);
  }
}

// Handle Create Post
async function handleCreatePost(e) {
  e.preventDefault();

  if (!Auth.isLoggedIn()) {
    showToast('Please log in to submit a community post.', 'warning');
    try {
      const modalEl = document.getElementById('newPostModal');
      const modal = window.bootstrap?.Modal?.getInstance(modalEl);
      if (modal) modal.hide();
    } catch (_err) { /* ignore */ }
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

      try {
        const modalEl = document.getElementById('newPostModal');
        const modal = window.bootstrap?.Modal?.getInstance(modalEl);
        if (modal) modal.hide();
      } catch (modalErr) {
        console.warn('Modal cleanup failed after successful post:', modalErr);
      }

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
