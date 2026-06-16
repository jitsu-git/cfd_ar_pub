/*
 * flow-field.js
 * CFD-AR デモ用の気流可視化コンポーネント（A-Frame）。
 *
 * いまは「合成（ダミー）の速度場」で部屋の循環気流を再現している。
 * 本番では velocity() を OpenFOAM から事前計算した値（テクスチャ参照や
 * 事前焼き込み軌跡）に差し替える。AR版・プレビュー版で共通利用する。
 */
(function () {
  if (typeof AFRAME === 'undefined') {
    console.error('[flow-field] A-Frame が読み込まれていません');
    return;
  }
  var THREE = AFRAME.THREE;

  // viridis 風カラーランプ（知覚均等・レインボー回避）。速度→色。
  var RAMP = [
    [0.267, 0.005, 0.329],
    [0.231, 0.322, 0.545],
    [0.128, 0.567, 0.551],
    [0.369, 0.789, 0.383],
    [0.993, 0.906, 0.144]
  ];
  function ramp(t, out) {
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    var x = t * (RAMP.length - 1);
    var i = Math.floor(x);
    if (i >= RAMP.length - 1) { i = RAMP.length - 2; }
    var f = x - i;
    var a = RAMP[i], b = RAMP[i + 1];
    out[0] = a[0] + (b[0] - a[0]) * f;
    out[1] = a[1] + (b[1] - a[1]) * f;
    out[2] = a[2] + (b[2] - a[2]) * f;
  }

  /*
   * 合成速度場。box中心を原点とした正規化座標 (nx, ny, nz) ∈ [-0.5, 0.5]
   * を受け取り、速度ベクトルを out に書き込む。
   * 上部は +x、下部は -x へ流れる大きな循環（換気の断面像）＋ゆるい3D成分。
   * 速度の最大値は約 1.06（maxSpeed のデフォルトと対応）。
   */
  function velocity(nx, ny, nz, out) {
    var ux = Math.tanh(ny * 3.0);
    var uy = -Math.sin(nx * Math.PI) * 0.5;
    var uz = 0.25 * Math.sin(nx * Math.PI) * Math.cos(ny * Math.PI);
    out.set(ux, uy, uz);
    return out;
  }

  AFRAME.registerComponent('flow-field', {
    schema: {
      count: { default: 6000 },                              // 粒子数
      dim: { type: 'vec3', default: { x: 1.4, y: 1.0, z: 1.0 } }, // 領域寸法（ローカル単位）
      speed: { default: 0.6 },                               // 移流スケール（単位/秒）
      pointSize: { default: 0.03 },                          // 粒子サイズ
      maxSpeed: { default: 1.06 },                           // 色正規化の上限
      paused: { default: false }
    },

    init: function () {
      var n = this.data.count;
      this.tmp = new THREE.Vector3();
      this.col3 = [0, 0, 0];
      this.positions = new Float32Array(n * 3);
      this.colors = new Float32Array(n * 3);
      this.ages = new Float32Array(n);
      this.life = new Float32Array(n);
      for (var i = 0; i < n; i++) { this.respawn(i, true); }

      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

      var mat = new THREE.PointsMaterial({
        size: this.data.pointSize,
        sizeAttenuation: true,
        vertexColors: true,
        map: this.makeSprite(),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.NormalBlending
      });

      this.points = new THREE.Points(geo, mat);
      this.el.setObject3D('flow', this.points);
    },

    // 丸いソフト粒子テクスチャ（四角いドット回避）
    makeSprite: function () {
      var c = document.createElement('canvas');
      c.width = c.height = 64;
      var g = c.getContext('2d');
      var grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0.0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.4, 'rgba(255,255,255,0.85)');
      grd.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(32, 32, 32, 0, Math.PI * 2);
      g.fill();
      return new THREE.CanvasTexture(c);
    },

    respawn: function (i, randomAge) {
      var d = this.data, ix = i * 3;
      this.positions[ix + 0] = (Math.random() - 0.5) * d.dim.x;
      this.positions[ix + 1] = (Math.random() - 0.5) * d.dim.y;
      this.positions[ix + 2] = (Math.random() - 0.5) * d.dim.z;
      this.life[i] = 2.0 + Math.random() * 3.0;
      this.ages[i] = randomAge ? Math.random() * this.life[i] : 0;
    },

    tick: function (time, dt) {
      if (this.data.paused || !this.points) { return; }
      var d = this.data;
      var step = dt / 1000;
      if (step > 0.05) { step = 0.05; }            // タブ復帰時の大ジャンプ抑制
      var n = d.count;
      var pos = this.positions, col = this.colors;
      var hx = d.dim.x * 0.5, hy = d.dim.y * 0.5, hz = d.dim.z * 0.5;
      for (var i = 0; i < n; i++) {
        var ix = i * 3;
        var nx = pos[ix] / d.dim.x;
        var ny = pos[ix + 1] / d.dim.y;
        var nz = pos[ix + 2] / d.dim.z;
        velocity(nx, ny, nz, this.tmp);
        var sp = this.tmp.length();
        pos[ix] += this.tmp.x * d.speed * step;
        pos[ix + 1] += this.tmp.y * d.speed * step;
        pos[ix + 2] += this.tmp.z * d.speed * step;
        ramp(sp / d.maxSpeed, this.col3);
        col[ix] = this.col3[0];
        col[ix + 1] = this.col3[1];
        col[ix + 2] = this.col3[2];
        this.ages[i] += step;
        if (this.ages[i] > this.life[i] ||
            pos[ix] > hx || pos[ix] < -hx ||
            pos[ix + 1] > hy || pos[ix + 1] < -hy ||
            pos[ix + 2] > hz || pos[ix + 2] < -hz) {
          this.respawn(i, false);
        }
      }
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    },

    remove: function () {
      if (this.points) { this.el.removeObject3D('flow'); }
    }
  });

  // UIから一括で再生/停止を切り替えるための簡易API
  window.FlowField = {
    setPaused: function (p) {
      var els = document.querySelectorAll('[flow-field]');
      for (var i = 0; i < els.length; i++) {
        els[i].setAttribute('flow-field', 'paused', p);
      }
    }
  };
})();
