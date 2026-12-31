# mise-berth: one ChRIS user's working container on a spoke (docs/dev-bastion.adoc, stand-in).
#
# Every version comes from pins.mjs, read at the build (the calypso and chell latest on npm,
# the Node a stratus deploy runs porter on, the latest Neovim with its recorded SHA-256):
#
#   docker build $(node images/mise-berth/pins.mjs | sed 's/^/--build-arg /') images/mise-berth
#
# No argument has a default: a build without them fails rather than guess.

ARG NODE_VERSION
FROM docker.io/library/node:${NODE_VERSION}-trixie-slim

ARG CALYPSO_VERSION
ARG CHELL_VERSION
ARG NVIM_VERSION
ARG NVIM_SHA256_X86_64
ARG NVIM_SHA256_ARM64
ARG GO_VERSION
ARG GO_SHA256_X86_64
ARG GO_SHA256_ARM64
ARG JULIA_VERSION
ARG JULIA_SHA256_X86_64
ARG JULIA_SHA256_ARM64
ARG TARGETARCH

RUN test -n "${CALYPSO_VERSION}" && test -n "${CHELL_VERSION}" \
    && test -n "${GO_VERSION}" && test -n "${GO_SHA256_X86_64}" && test -n "${GO_SHA256_ARM64}" \
    && test -n "${JULIA_VERSION}" && test -n "${JULIA_SHA256_X86_64}" && test -n "${JULIA_SHA256_ARM64}" \
    && test -n "${NVIM_VERSION}" && test -n "${NVIM_SHA256_X86_64}" && test -n "${NVIM_SHA256_ARM64}" \
    || { echo 'mise-berth: build with the arguments images/mise-berth/pins.mjs prints' >&2; exit 1; }

LABEL org.opencontainers.image.title="mise-berth" \
      org.opencontainers.image.description="One ChRIS user's working container: calypso and chell, Python with the imaging stack, compilers, editors and a developer's tools; no Docker, no cloud CLIs, no keys." \
      org.opencontainers.image.source="https://github.com/HARBOR-Medical-AI/mise" \
      org.opencontainers.image.licenses="MIT" \
      org.fnndsc.mise.calypso="${CALYPSO_VERSION}" \
      org.fnndsc.mise.chell="${CHELL_VERSION}" \
      org.fnndsc.mise.nvim="${NVIM_VERSION}"

# The system: compilers (node-pty builds from source), Debian's Python, the shells (bash and
# zsh), editors, the tools a working day reaches for, the DICOM tools, and tini as PID 1.
# The slim base leaves manual pages out of every package; a berth is where they are read,
# so that rule goes before anything is installed. Debian names fd `fdfind` and bat `batcat`;
# both also answer to their own names. The prompt's tools (starship, atuin, broot, lsd) and a
# login's small pleasures (fortune, cal, figlet) are here because a home's dotfiles ask for
# them and a berth's user cannot install a package; fortune and its like live in /usr/games.
# nss_wrapper gives an arbitrary uid a name without a writable /etc/passwd (entrypoint.sh).
RUN rm -f /etc/dpkg/dpkg.cfg.d/docker \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
       ca-certificates curl wget git git-lfs openssh-client rsync \
       gcc g++ make just cmake pkg-config \
       python3 python3-dev python3-pip python3-venv \
       zsh bash-completion tmux man-db \
       emacs-nox vim nano less procps htop tree file zip unzip \
       ripgrep fd-find fzf jq bat lsd \
       starship atuin broot zsh-autosuggestions zsh-syntax-highlighting \
       fortune-mod fortunes-min ncal finger figlet toilet cpufetch fastfetch \
       dcmtk dcm2niix \
       iputils-ping bind9-dnsutils traceroute netcat-openbsd iproute2 \
       gdb strace sqlite3 postgresql-client git-annex \
       ffmpeg imagemagick pandoc \
       r-base-core default-jdk-headless \
       libnss-wrapper tini \
    && ln -s /usr/bin/fdfind /usr/local/bin/fd \
    && ln -s /usr/bin/batcat /usr/local/bin/bat \
    && rm -rf /var/lib/apt/lists/*

# LaTeX, enough for a paper and for pandoc's and Jupyter's PDFs; a layer of its own for its size.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       texlive-latex-recommended texlive-latex-extra texlive-fonts-recommended texlive-xetex texlive-science lmodern latexmk \
    && rm -rf /var/lib/apt/lists/*

# GitHub's CLI, the latest from GitHub's own package archive (Debian's copy trails it).
RUN curl -fsSL -o /usr/share/keyrings/githubcli-archive-keyring.gpg https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends gh \
    && gh --version \
    && rm -rf /var/lib/apt/lists/*

# The image is the user's Python: its packages go in the system site, and a user's own
# `pip install --user` lands in their persistent home. Debian's externally-managed marker
# guards apt's Python from pip; nothing here installs Python packages through apt but pip itself.
RUN rm -f /usr/lib/python3*/EXTERNALLY-MANAGED \
    && pip install --no-cache-dir uv \
    && uv pip install --system --no-cache \
       numpy scipy pandas matplotlib scikit-image scikit-learn \
       nibabel pydicom SimpleITK nilearn chris_plugin \
       ipython jupyterlab datalad \
    && rm -rf /root/.cache

# PyTorch for the processor: a berth has no GPU, and the default build carries gigabytes of CUDA.
RUN uv pip install --system --no-cache --index-url https://download.pytorch.org/whl/cpu torch torchvision \
    && rm -rf /root/.cache

# Python 3.12, 3.13 and 3.14 by name. Debian's own is 3.13, the one `python3` runs and the
# one that holds the packages above; 3.12 and 3.14 are uv's builds under /opt/python, bare,
# for a venv of the user's own (`uv venv --python 3.14`, `python3.12 -m venv`).
ENV UV_PYTHON_INSTALL_DIR=/opt/python
RUN test "$(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])')" = "3.13" \
    && uv python install --no-bin 3.12 3.14 \
    && for v in 3.12 3.14; do ln -s "$(ls -d /opt/python/cpython-${v}.*/bin/python${v})" "/usr/local/bin/python${v}"; done \
    && chmod -R a+rX /opt/python \
    && python3.12 --version && python3.13 --version && python3.14 --version \
    && rm -rf /root/.cache

# The latest upstream Neovim, its tarball checked against the SHA-256 GitHub records for it.
RUN case "${TARGETARCH:-amd64}" in \
      amd64) arch=x86_64; sum="${NVIM_SHA256_X86_64}" ;; \
      arm64) arch=arm64; sum="${NVIM_SHA256_ARM64}" ;; \
      *) echo "mise-berth: no Neovim for ${TARGETARCH}" >&2; exit 1 ;; \
    esac \
    && curl -fsSL -o /tmp/nvim.tar.gz "https://github.com/neovim/neovim/releases/download/${NVIM_VERSION}/nvim-linux-${arch}.tar.gz" \
    && echo "${sum}  /tmp/nvim.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/nvim.tar.gz -C /opt \
    && ln -s "/opt/nvim-linux-${arch}/bin/nvim" /usr/local/bin/nvim \
    && rm /tmp/nvim.tar.gz

# Go and Julia, the latest upstream, each tarball checked against the SHA-256 its project records.
RUN case "${TARGETARCH:-amd64}" in \
      amd64) go_arch=amd64; go_sum="${GO_SHA256_X86_64}"; jl_dir=x64; jl_arch=x86_64; jl_sum="${JULIA_SHA256_X86_64}" ;; \
      arm64) go_arch=arm64; go_sum="${GO_SHA256_ARM64}"; jl_dir=aarch64; jl_arch=aarch64; jl_sum="${JULIA_SHA256_ARM64}" ;; \
      *) echo "mise-berth: no Go or Julia for ${TARGETARCH}" >&2; exit 1 ;; \
    esac \
    && curl -fsSL -o /tmp/go.tar.gz "https://go.dev/dl/go${GO_VERSION}.linux-${go_arch}.tar.gz" \
    && echo "${go_sum}  /tmp/go.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/go.tar.gz -C /opt \
    && ln -s /opt/go/bin/go /opt/go/bin/gofmt /usr/local/bin/ \
    && curl -fsSL -o /tmp/julia.tar.gz "https://julialang-s3.julialang.org/bin/linux/${jl_dir}/${JULIA_VERSION%.*}/julia-${JULIA_VERSION}-linux-${jl_arch}.tar.gz" \
    && echo "${jl_sum}  /tmp/julia.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/julia.tar.gz -C /opt \
    && ln -s "/opt/julia-${JULIA_VERSION}/bin/julia" /usr/local/bin/julia \
    && rm /tmp/go.tar.gz /tmp/julia.tar.gz

# Rust's stable toolchain, by rustup, which checks what it downloads. The tools are linked past
# rustup's own shims, which want a writable home for settings; cargo keeps its crates in ~/.cargo.
RUN export RUSTUP_HOME=/opt/rust/rustup CARGO_HOME=/opt/rust/cargo \
    && curl -fsSL https://sh.rustup.rs | sh -s -- -y --no-modify-path --profile minimal --component clippy,rustfmt \
    && ln -s "$(ls -d /opt/rust/rustup/toolchains/stable-*)"/bin/* /usr/local/bin/ \
    && chmod -R a+rX /opt/rust

# The coding agents. Each person signs in with their own account, kept in their home; the image
# is read-only, so the agents do not update themselves.
ENV DISABLE_AUTOUPDATER=1
RUN npm install -g --no-fund --no-audit @anthropic-ai/claude-code@latest @openai/codex@latest \
    && npm cache clean --force \
    && rm -rf /root/.cache /root/.npm

# calypso and chell, the latest published when the image was built, installed as porter
# installs them: one tree, so the session's chell and the calypso it starts share one brasa
# (two global installs each carry their own, and the daemon finds no backend in its copy).
RUN mkdir -p /opt/mise \
    && cd /opt/mise \
    && printf '{"name":"mise-berth","private":true,"dependencies":{"@fnndsc/calypso":"%s","@fnndsc/chell":"%s"}}\n' "${CALYPSO_VERSION}" "${CHELL_VERSION}" > package.json \
    && npm install --no-fund --no-audit --omit=dev \
    && ln -s /opt/mise/node_modules/.bin/chell /usr/local/bin/chell \
    && ln -s /opt/mise/node_modules/.bin/calypso /usr/local/bin/calypso \
    && npm cache clean --force \
    && rm -rf /root/.cache /root/.npm

# The user's places: a home made at start under /home (sticky and open, as /tmp is, so any
# uid can make its own), the ChRIS data they anchor at /anchors and their results at
# /outgoing (two mount points the launcher fills from one work volume the user owns, named
# to the session by MISE_BERTH_ANCHORS and MISE_BERTH_OUTGOING), the token at
# /run/mise/token (a tmpfs the launcher writes). The node user the base image carries is
# removed: the berth's one user is the one the launcher names.
RUN userdel -r node 2>/dev/null || true \
    && chmod 1777 /home \
    && mkdir -p /anchors /outgoing /run/mise

COPY entrypoint.sh /usr/local/bin/mise-berth
RUN chmod 0755 /usr/local/bin/mise-berth

ENV LANG=C.UTF-8 \
    EDITOR=nvim \
    PATH=/usr/local/bin:/usr/bin:/bin:/usr/games

USER 65534:65534
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/mise-berth"]
