// Special finishes are shared without modifying the app's cached materials.
const finishes = new WeakMap();
function finish(base, properties) {
  if (!finishes.has(base)) finishes.set(base, Object.assign(base.clone(), properties));
  return finishes.get(base);
}

export function buildFurniture(parent, f, { THREE, box, cyl, mat }) {
  const { w = 1, d = 1, h = .6, color: c = '#cbb79a', type } = f;
  const g = new THREE.Group();
  g.position.set(f.x ?? 0, f.baseY ?? 0, f.z ?? 0);
  g.rotation.y = (f.rot ?? 0); // rot: 0=正面朝南, +90°=朝東, -90°=朝西, 180°=朝北
  // Local dimensions are fractions of the envelope. Deep cabinets face along X.
  const side = false; // w=正面寬, d=深度, 朝向一律由 rot 決定
  const W = side ? d : w, D = side ? w : d;
  g.scale.set(w, h, d);
  const wood = '#755139', ivory = '#faf5ec', ink = '#212930', steel = '#adb6b9';
  const chrome = { rough: .26, metal: .65 };
  const pair = [-1, 1];
  const tint = (color, amount) => '#' + new THREE.Color(c)
    .lerp(new THREE.Color(color), amount).getHexString();
  const shade = tint('#17130f', .38), pale = tint(ivory, .34);
  const B = (a, b, e, x, y, z, color = c, opts) => side
    ? box(g, e, b, a, z, y, -x, color, opts)
    : box(g, a, b, e, x, y, z, color, opts);
  const C = (top, bottom, height, x, y, z, color) =>
    cyl(g, top, bottom, height, x, y, z, color, 24);

  function shape(geometry, color, x, y, z, a, b, e) {
    const mesh = new THREE.Mesh(geometry, mat(color));
    mesh.position.set(x, y, z);
    mesh.scale.set(a, b, e);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  }
  let sphere;
  function oval(x, y, z, a, b, e, color) {
    sphere ??= new THREE.SphereGeometry(1, 16, 12);
    return shape(sphere, color, x, y, z, a, b, e);
  }
  function feet(height, width, depth) {
    for (const i of pair) for (const j of pair)
      B(width, height, depth, i*.41, height/2, j*.41, wood);
  }
  function cabinet(top, count, span = .96) {
    B(span*.91, .08, .78, 0, .04, 0, shade);
    B(span, top-.08, .86, 0, (top+.08)/2, -.03, shade);
    const pitch = span/count;
    for (let i = 0; i < count; i++) {
      const x = (i-(count-1)/2)*pitch;
      B(pitch*.975, top-.1, .055, x, (top+.08)/2, .4275);
      B(.018, Math.min(.15, top*.26), .045, x+(i%2 ? -1 : 1)*pitch*.37,
        top*.64, .4775, steel, chrome);
    }
  }
  function screen(x, y, z, width, height, frame) {
    B(width, height, .07, x, y, z, frame);
    const glow = finish(mat('#344f62', .2), { emissive: new THREE.Color('#102535') });
    B(width*.96, height*.92, .012, x, y, z+.041, ink, { material: glow, cast: false });
  }
  function tap(y, height) {
    B(.045, height, .05, 0, y+height/2, -.395, steel, chrome);
    B(.045, height*.16, .22, 0, y+height*.92, -.26, steel, chrome);
    B(.045, height*.22, .045, 0, y+height*.73, -.173, steel, chrome);
  }
  // Front-facing circular parts compensate for unequal width and height.
  function dial(x, y, radius, z, depth, color) {
    const mesh = C(radius, radius, depth, x, y, z, color);
    mesh.rotation.x = Math.PI/2;
    mesh.scale.z = w/h;
  }

  switch (type) {
    case 'bed': {
      feet(.14, .065, .065);
      B(1, .26, 1, 0, .27, 0, wood);
      B(1, .6, .055, 0, .7, -.4725, wood);
      for (const i of pair) B(.47, .49, .035, i*.24, .72, -.4275, shade);
      B(.97, .29, .92, 0, .545, .035, ivory);
      B(.99, .105, .63, 0, .7425, .18);
      B(.99, .045, .105, 0, .8175, -.08, pale);
      B(.99, .012, .012, 0, .846, -.039, shade);
      const n = w/d < .6 ? 1 : 2;
      for (let i = 0; i < n; i++)
        oval((i-(n-1)/2)*.46, .765, -.285, .42/n, .11, .12, ivory);
      break;
    }
    case 'sofa': {
      feet(.13, .05, .085);
      B(1, .23, 1, 0, .245, 0, shade);
      B(1, .58, .15, 0, .65, -.425);
      for (const i of pair) {
        B(.1, .39, .85, i*.45, .555, .075);
        oval(i*.315, .735, .015, .081, .21, .095, i > 0 ? ivory : '#c58055');
      }
      const n = w/d > 2.3 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const x = (i-(n-1)/2)*.8/n;
        B(.78/n, .2, .68, x, .46, .15);
        B(.78/n, .012, .01, x, .525, .495, pale);
        B(.78/n, .64, .2, x, .68, -.25, pale);
      }
      break;
    }
    case 'chair':
      feet(.46, .085, .085);
      B(1, .065, 1, 0, .4925, 0, wood);
      B(.96, .055, .83, 0, .5525, .065);
      for (const i of pair) B(.07, .42, .07, i*.41, .735, -.39, wood);
      for (let i = -2; i <= 2; i++)
        B(.198, .27, .075, i*.19, .865, -.46+.018*i*i, c, { rotY: -.18*i });
      break;
    case 'table':
      feet(.92, .05, .08);
      for (const i of pair) {
        B(.78, .095, .045, 0, .8725, i*.41, shade);
        B(.035, .095, .75, i*.41, .8725, 0, shade);
      }
      B(1, .08, 1, 0, .96, 0);
      break;
    case 'desk':
      B(1, .06, 1, 0, .66, 0);
      B(.28, .63, .86, -.33, .315, -.025, shade);
      B(.045, .63, .9, .45, .315, 0, shade);
      for (const y of [.125, .325, .525]) {
        B(.27, .19, .045, -.33, y, .4275);
        B(.11, .018, .035, -.33, y+.045, .4675, steel, chrome);
      }
      if ((f.label || '').includes('梳妝')) {
        B(.5, .34, .03, .06, .86, -.42, shade);
        B(.45, .3, .012, .06, .86, -.4, '#c4dbe4', { rough: .1, metal: .45 });
        B(.16, .03, .1, .3, .705, .1, '#c97e4a');
      } else {
        B(.17, .015, .16, .06, .6975, -.24, ink);
        B(.04, .095, .045, .06, .75, -.24, ink);
        screen(.06, .89, -.24, .42, .22, ink);
        B(.36, .02, .23, .06, .7, .175, ivory);
        for (const z of [.11, .17, .23]) B(.33, .006, .04, .06, .713, z, steel);
      }
      break;
    case 'wardrobe':
      cabinet(1, W/D > 2.5 ? 4 : 2, 1);
      break;
    case 'shelf': {
      cabinet(.27, 2);
      B(1, .73, .05, 0, .635, -.475, shade);
      for (const i of pair) B(.035, .73, .95, i*.4825, .635, .025);
      const books = ['#495d65', '#bc744f', ivory, '#71846d', '#c59961'];
      for (let row = 0; row < 4; row++) {
        const y = .27+row*.235;
        B(.93, .025, .95, 0, y+.0125, .025);
        if (row === 3) break;
        for (let i = 0; i < 7; i++) {
          const height = .125+.016*((i*3+row)%5);
          B(.06, height, .54, (row%2 ? -1 : 1)*(-.42+i*.065), y+.025+height/2,
            .095, books[(row+i)%books.length]);
        }
      }
      break;
    }
    case 'counter':
    case 'island':
      cabinet(.93, W/D > 2.5 ? 4 : 2, type === 'island' ? .86 : .96);
      B(1, .07, 1, 0, .965, 0, ivory, { rough: .35 });
      break;
    case 'fridge':
      B(1, 1, .86, 0, .5, -.07, ink);
      for (const [y, height, handle] of [[.322, .636, .51], [.827, .338, .76]]) {
        B(1, height, .08, 0, y, .4, c, { rough: .35, metal: .32 });
        B(.033, .19, .06, -.395, handle, .47, steel, chrome);
      }
      break;
    case 'tv':
      B(.94, .28, .96, 0, .14, 0, wood);
      for (const i of pair) {
        B(.45, .21, .02, i*.232, .14, .49, '#a88a68');
        B(.035, .08, .28, i*.32, .32, -.12, ink);
      }
      { const sh = Math.min(.68, (w * 9 / 16) / h); screen(0, .3 + sh / 2, -.12, 1, sh, c); }
      break;
    case 'bath':
      B(1, .68, 1, 0, .34, 0);
      for (const i of pair) {
        B(.09, .12, 1, i*.455, .74, 0);
        B(.82, .12, .09, 0, .74, i*.455);
      }
      B(.82, .035, .82, 0, .6975, 0, '#afd6dd', { rough: .12, cast: false });
      tap(.68, .32);
      break;
    case 'toilet':
      B(.96, .92, .245, 0, .46, -.365);
      B(1, .06, .27, 0, .95, -.365, pale);
      C(.065, .065, .02, 0, .99, -.365, steel).scale.z = .6;
      C(.38, .29, .33, 0, .165, .075, c).scale.z = .8;
      oval(0, .39, .12, .48, .17, .365, c);
      oval(0, .54, .12, .36, .04, .27, '#bed3d6');
      shape(new THREE.TorusGeometry(.84, .16, 10, 32), ivory,
        0, .578, .12, .49, .37, .23).rotation.x = -Math.PI/2;
      break;
    case 'sink':
      cabinet(.53, 2);
      B(1, .055, 1, 0, .5575, 0, ivory);
      C(.39, .31, .075, 0, .6225, .075, ivory).scale.z = .83;
      C(.342, .342, .006, 0, .663, .075, '#d2e2e6').scale.z = .83;
      C(.032, .032, .006, 0, .669, .075, steel);
      tap(.585, .21);
      if ((f.label || '').includes('衛')) {
        B(.86, .36, .04, 0, .82, -.48, shade);
        B(.81, .325, .012, 0, .82, -.454, '#c4dbe4', { rough: .1, metal: .45 });
      }
      break;
    case 'shower': {
      B(1, .035, 1, 0, .0175, 0, ivory);
      const glass = finish(mat(c, .11), { transparent: true, opacity: .29, depthWrite: false });
      const opts = { material: glass, cast: false };
      B(.6, .965, .016, .2, .5175, .49, c, opts);
      B(.016, .965, .98, .49, .5175, -.01, c, opts);
      for (const x of [-.1, .488]) B(.021, .965, .024, x, .5175, .488, steel, chrome);
      B(.025, .6, .03, -.2, .62, -.47, steel, chrome);
      B(.025, .015, .27, -.2, .92, -.335, steel, chrome);
      C(.09, .12, .025, -.2, .9, -.2, steel);
      C(.105, .105, .005, -.2, .885, -.2, ink);
      C(.07, .07, .006, .24, .038, -.28, steel);
      for (const i of [-1, 0, 1]) B(.085, .002, .01, .24, .042, -.28+i*.028, ink);
      break;
    }
    case 'washer': {
      B(1, 1, .9, 0, .5, -.05, c, { rough: .4 });
      const r = Math.min(.35, .33*h/w);
      dial(0, .435, r, .425, .05, steel);
      dial(0, .435, r*.87, .46, .02, ink);
      dial(0, .435, r*.72, .48, .02, '#405765');
      B(.96, .16, .035, 0, .89, .4175, pale);
      B(.27, .075, .012, .28, .89, .441, ink);
      dial(0, .89, Math.min(.073, .065*h/w), .4675, .065, shade);
      break;
    }
    case 'stove': {
      B(1, .91, .89, 0, .455, -.055);
      B(1, .05, 1, 0, .935, 0, ink);
      const r = Math.min(w, d)*.16;
      for (const i of pair) for (const j of pair) {
        for (const [radius, y, color] of [[r, .97, steel], [r*.77, .99, ink]])
          C(radius/w, radius/w, .02, i*.24, y, j*.24, color).scale.z = w/d;
      }
      for (const x of [-.33, -.11, .11, .33])
        dial(x, .815, Math.min(.052, .06*h/w), .435, .08, ink);
      B(.92, .6, .05, 0, .385, .415, ink);
      B(.78, .4, .012, 0, .35, .446, '#35424a');
      B(.8, .04, .06, 0, .63, .47, steel, chrome);
      break;
    }
    case 'plant': {
      const small = h <= .65;
      const green = tint('#183e22', .65);
      const pot = small ? '#dfc7ab' : '#ae6749';
      C(small ? .21 : .36, small ? .14 : .27, .23, 0, .115, 0, pot);
      if (small) {
        C(.105, .21, .095, 0, .2775, 0, pot);
        C(.115, .115, .065, 0, .3575, 0, ivory);
      } else {
        C(.38, .38, .045, 0, .2525, 0, pot);
        C(.34, .34, .012, 0, .281, 0, wood);
      }
      // Tilt stems in local coordinates so both endpoints follow the envelope.
      function stem(x, y, z) {
        const start = small ? .32 : .28;
        const end = new THREE.Vector3(x, y-start, z);
        const radius = small ? .012 : .026;
        const branch = C(radius, radius*1.2, end.length(), x/2, (y+start)/2, z/2, green);
        branch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.normalize());
      }
      if (small) {
        for (const i of pair) {
          oval(i*.185, .535, 0, .226, .062, .092, green).rotation.z = i*.51;
          oval(0, .59, i*.15, .085, .055, .2, c).rotation.x = -i*.55;
        }
        for (const [x, y, z, color] of [[0, .94, -.08, ivory], [-.23, .78, .08, '#e3a387'],
          [.22, .825, .105, '#f1c7ae']]) {
          stem(x, y, z);
          for (let i = 0; i < 5; i++) {
            const angle = i*2*Math.PI/5;
            oval(x+.072*Math.cos(angle), y, z+.072*Math.sin(angle), .07, .05, .07, color);
          }
          oval(x, y+.025, z, .051, .035, .051, '#d69a39');
        }
      } else {
        for (const [x, y, z, a, b, e, color] of [
          [-.21, .5, .1, .27, .138, .29, green],
          [.16, .59, -.18, .32, .17, .29, shade],
          [.19, .68, .19, .24, .145, .28, c],
          [-.15, .75, -.11, .31, .155, .34, green],
          [.055, .861, .035, .22, .139, .24, c]
        ]) {
          stem(x, y, z);
          oval(x, y, z, a, b, e, color);
          oval(x-a*.31, y+b*.45, z+e*.42, a*.59, b*.42, e*.57, pale);
        }
      }
      break;
    }
    case 'rug': {
      const fabric = { cast: false, rough: 1 };
      B(1, .7, 1, 0, .35, 0, c, fabric);
      B(.94, .1, .94, 0, .75, 0, shade, fabric);
      B(.92, .1, .92, 0, .85, 0, pale, fabric);
      B(.85, .1, .85, 0, .95, 0, c, fabric);
      break;
    }
    case 'door':
      // Layout anchors the hinge edge at x=0.
      for (const x of [.025, .975]) B(.05, .97, 1, x, .485, 0, shade);
      B(1, .03, 1, .5, .985, 0, shade);
      B(.9, .965, .54, .5, .4825, 0);
      for (const i of pair) {
        B(.68, .76, .04, .5, .49, i*.29, pale);
        B(.64, .74, .04, .5, .49, i*.33);
        B(.04, .062, .13, .87, .48, i*.335, steel, chrome);
        B(.145, .015, .1, .82, .48, i*.45, steel, chrome);
      }
      break;
    default:
      B(1, 1, 1, 0, .5, 0);
  }
  parent.add(g);
  return g;
}
