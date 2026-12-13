# Smooth closed outlines through hand-placed points (Catmull-Rom -> cubic Bezier), right half mirrored.
def cr(pts, closed=True, t=0.5):
    n = len(pts); out = f"M{pts[0][0]:.2f} {pts[0][1]:.2f}"
    for i in range(n if closed else n - 1):
        p0, p1, p2, p3 = pts[i-1], pts[i], pts[(i+1) % n], pts[(i+2) % n]
        c1 = (p1[0] + (p2[0]-p0[0])*t/3, p1[1] + (p2[1]-p0[1])*t/3)
        c2 = (p2[0] - (p3[0]-p1[0])*t/3, p2[1] - (p3[1]-p1[1])*t/3)
        out += f"C{c1[0]:.2f} {c1[1]:.2f} {c2[0]:.2f} {c2[1]:.2f} {p2[0]:.2f} {p2[1]:.2f}"
    return out + "Z"
mir = lambda pts: [(40 - x, y) for x, y in pts]
# torso + legs, right half from the neck down the outside and back up the inside of the leg
R = [(21.9,11.4),(22.4,13.6),(25.5,14.8),(28.4,15.9),(28.6,19),(27.9,23),(26.8,27.6),(26.9,31),(27.8,34.6),
     (27.9,39.5),(27.1,44.5),(26.3,47.8),(26.8,51.5),(26.1,56),(24.9,59.6),(25.9,61.7),(24.6,62.8),(22.2,62.6),(21.9,60.4),
     (22.1,57.5),(21.7,52.5),(21.7,48),(21.4,43),(21,38.8),(20,37)]
body = R + mir(R[:-1])[::-1]
# right arm, from the top of the shoulder down the outside, up the inside to the armpit
A = [(27.2,15.3),(30.2,15.9),(32,18.2),(32.6,22),(33,26),(33.5,29.4),(34.1,33.5),(34.2,37.4),(34.5,40.2),(33.9,42.8),
     (32.4,43.3),(31.5,41.2),(31.4,38.4),(30.7,34.2),(29.8,30),(29.2,26.6),(28.7,22.8),(28.2,19.5)]
print("BODY", cr(body)); print("ARMR", cr(A)); print("ARML", cr(mir(A)))
