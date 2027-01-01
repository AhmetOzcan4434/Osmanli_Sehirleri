using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;

namespace OsmanliSehirleri
{
    /// <summary>
    /// Smooth damped city camera controller:
    /// - Right-mouse orbit, middle-mouse & WASD/Arrow pan, scroll zoom-to-cursor
    /// - Isometric preset & Eye-level street cinematic preset (focusing hovered/nearest building)
    /// - First-Person walk toggle (F key) for exploring Ottoman streets at human eye height!
    /// </summary>
    public class CityCameraController : MonoBehaviour
    {
        [Header("References")]
        public CityGrid cityGrid;

        [Header("Orbit Settings")]
        public float minDistance = 4f;
        public float maxDistance = 1440f;
        public float minPitchDeg = 5f;
        public float maxPitchDeg = 86f;
        public float orbitSensitivity = 0.28f;
        public float panSensitivity = 1.2f;
        public float zoomSpeed = 0.16f;
        public float damping = 10f;
        public float minCameraY = 1.8f;

        [Header("First-Person Walk Settings")]
        public float walkHeight = 1.75f;
        public float walkSpeed = 7.5f;
        public float sprintSpeed = 20f;
        public float lookSensitivity = 0.25f;

        public bool IsFirstPerson { get; private set; }
        public Vector3 OrbitTarget => _target;

        public event Action<bool> OnFirstPersonChanged;

        private Camera _cam;
        private readonly Plane _groundPlane = new Plane(Vector3.up, Vector3.zero);

        // Orbit state (current & desired for smooth damping)
        private Vector3 _target;
        private Vector3 _desiredTarget;
        private float _yawDeg = 45f;
        private float _desiredYawDeg = 45f;
        private float _pitchDeg = 33f;
        private float _desiredPitchDeg = 33f;
        private float _distance = 470f;
        private float _desiredDistance = 470f;

        // First-person walk state
        private Vector3 _fpPos;
        private float _fpYaw;
        private float _fpPitch;

        private Vector3 _lastMousePos;
        private bool _orbitDragging;
        private bool _panDragging;

        private void Awake()
        {
            _cam = GetComponent<Camera>();
            if (_cam == null) _cam = Camera.main;
            if (cityGrid == null) cityGrid = FindObjectOfType<CityGrid>();
        }

        private void Start()
        {
            SetIsometricView(instant: true);
        }

        private void Update()
        {
            if (Input.GetKeyDown(KeyCode.F))
            {
                ToggleFirstPerson();
                return;
            }

            if (IsFirstPerson)
            {
                if (Input.GetKeyDown(KeyCode.Escape))
                {
                    SetFirstPerson(false);
                    return;
                }
                UpdateFirstPerson();
            }
            else
            {
                UpdateOrbitInput();
                ApplyOrbitTransform();
            }
        }

        public void SetIsometricView(bool instant = false)
        {
            if (IsFirstPerson)
                SetFirstPerson(false);

            float cx = GridConfig.MapWidth * 0.5f;
            float cz = GridConfig.MapHeight * 0.5f;
            Vector3 target = new Vector3(cx, 0f, cz);
            Vector3 camPos = new Vector3(cx + 280f, 260f, cz + 280f);
            SetOrbitFromPositions(target, camPos, instant);
        }

        /// <summary>
        /// Eye-level street cinematic preset focusing the hovered or nearest non-procedural building,
        /// faithfully ported from city.js eyeLevelCamera().
        /// </summary>
        public void SetEyeLevelView(PlacedBuilding hovered = null, bool instant = false)
        {
            if (IsFirstPerson)
                SetFirstPerson(false);

            PlacedBuilding focus = hovered;

            if (focus == null && cityGrid != null && cityGrid.Count > 0)
            {
                IReadOnlyList<PlacedBuilding> placed = cityGrid.Placed;
                bool hasStructure = false;
                for (int i = 0; i < placed.Count; i++)
                {
                    if (BuildingCatalog.TryGet(placed[i].type, out BuildingDef d) && !d.procedural)
                    {
                        hasStructure = true;
                        break;
                    }
                }

                float bestDistSq = float.PositiveInfinity;
                for (int i = 0; i < placed.Count; i++)
                {
                    PlacedBuilding p = placed[i];
                    if (p.instance == null) continue;
                    if (hasStructure && BuildingCatalog.TryGet(p.type, out BuildingDef d) && d.procedural)
                        continue;

                    Vector3 pos = p.instance.transform.position;
                    float dx = pos.x - _target.x;
                    float dz = pos.z - _target.z;
                    float d2 = dx * dx + dz * dz;
                    if (d2 < bestDistSq)
                    {
                        bestDistSq = d2;
                        focus = p;
                    }
                }
            }

            if (focus != null && focus.instance != null && TryGetObjectBounds(focus.instance, out Bounds box))
            {
                Vector3 center = box.center;
                Vector3 size = box.size;
                float span = Mathf.Max(size.x, size.z, 24f);
                float dist = Mathf.Clamp(span * 1.18f, 34f, 135f);
                float eyeY = Mathf.Clamp(size.y * 0.16f, 2.4f, 5.5f);
                float targetY = Mathf.Clamp(size.y * 0.42f, 3.0f, 18f);
                float angle = Mathf.PI * 0.22f;

                Vector3 target = new Vector3(center.x, targetY, center.z);
                Vector3 camPos = new Vector3(
                    center.x + Mathf.Cos(angle) * dist,
                    eyeY,
                    center.z + Mathf.Sin(angle) * dist
                );
                SetOrbitFromPositions(target, camPos, instant);
            }
            else
            {
                float cx = GridConfig.MapWidth * 0.5f;
                float cz = GridConfig.MapHeight * 0.5f;
                SetOrbitFromPositions(
                    new Vector3(cx, 10f, cz),
                    new Vector3(cx + 58f, 3.2f, cz + 46f),
                    instant
                );
            }
        }

        public void ToggleFirstPerson()
        {
            SetFirstPerson(!IsFirstPerson);
        }

        public void SetFirstPerson(bool enabled)
        {
            if (IsFirstPerson == enabled) return;
            IsFirstPerson = enabled;

            if (IsFirstPerson)
            {
                // Drop to human eye height near current orbit target or camera XZ
                Vector3 startPos = new Vector3(_target.x, walkHeight, _target.z);
                float margin = CityGrid.SeaMargin * GridConfig.CellSize;
                startPos.x = Mathf.Clamp(startPos.x, -margin, GridConfig.MapWidth + margin);
                startPos.z = Mathf.Clamp(startPos.z, -margin, GridConfig.MapHeight + margin);

                _fpPos = startPos;
                Vector3 flatFwd = transform.forward;
                flatFwd.y = 0f;
                if (flatFwd.sqrMagnitude < 0.001f) flatFwd = Vector3.forward;
                flatFwd.Normalize();

                _fpYaw = Mathf.Atan2(flatFwd.x, flatFwd.z) * Mathf.Rad2Deg;
                _fpPitch = 0f;
                transform.position = _fpPos;
                transform.rotation = Quaternion.Euler(_fpPitch, _fpYaw, 0f);
            }
            else
            {
                // Return smoothly to orbit looking at the spot we walked to
                Vector3 fwd = Quaternion.Euler(0f, _fpYaw, 0f) * Vector3.forward;
                Vector3 target = new Vector3(_fpPos.x, 0f, _fpPos.z) + fwd * 12f;
                Vector3 camPos = _fpPos - fwd * 28f + Vector3.up * 22f;
                SetOrbitFromPositions(target, camPos, instant: true);
            }

            OnFirstPersonChanged?.Invoke(IsFirstPerson);
        }

        private void SetOrbitFromPositions(Vector3 target, Vector3 camPos, bool instant)
        {
            Vector3 offset = camPos - target;
            float dist = Mathf.Clamp(offset.magnitude, minDistance, maxDistance);
            float pitch = Mathf.Asin(Mathf.Clamp(offset.y / Mathf.Max(dist, 0.001f), -0.99f, 0.99f)) * Mathf.Rad2Deg;
            float yaw = Mathf.Atan2(offset.x, offset.z) * Mathf.Rad2Deg;

            _desiredTarget = target;
            _desiredDistance = dist;
            _desiredPitchDeg = Mathf.Clamp(pitch, minPitchDeg, maxPitchDeg);
            _desiredYawDeg = yaw;

            if (instant)
            {
                _target = _desiredTarget;
                _distance = _desiredDistance;
                _pitchDeg = _desiredPitchDeg;
                _yawDeg = _desiredYawDeg;
                ApplyOrbitTransformImmediate();
            }
        }

        private void UpdateOrbitInput()
        {
            bool overUI = EventSystem.current != null && EventSystem.current.IsPointerOverGameObject();

            // Right-mouse orbit
            if (Input.GetMouseButtonDown(1) && !overUI)
            {
                _orbitDragging = true;
                _lastMousePos = Input.mousePosition;
            }
            else if (Input.GetMouseButtonUp(1))
            {
                _orbitDragging = false;
            }

            if (_orbitDragging && Input.GetMouseButton(1))
            {
                Vector3 delta = Input.mousePosition - _lastMousePos;
                _lastMousePos = Input.mousePosition;
                _desiredYawDeg += delta.x * orbitSensitivity;
                _desiredPitchDeg = Mathf.Clamp(_desiredPitchDeg - delta.y * orbitSensitivity, minPitchDeg, maxPitchDeg);
            }

            // Middle-mouse pan
            if (Input.GetMouseButtonDown(2) && !overUI)
            {
                _panDragging = true;
                _lastMousePos = Input.mousePosition;
            }
            else if (Input.GetMouseButtonUp(2))
            {
                _panDragging = false;
            }

            if (_panDragging && Input.GetMouseButton(2))
            {
                Vector3 delta = Input.mousePosition - _lastMousePos;
                _lastMousePos = Input.mousePosition;

                float panScale = Mathf.Max(0.05f, _desiredDistance * 0.0015f) * panSensitivity;
                Vector3 right = transform.right;
                right.y = 0f;
                right.Normalize();
                Vector3 forward = Vector3.Cross(right, Vector3.up);

                _desiredTarget -= right * (delta.x * panScale);
                _desiredTarget -= forward * (delta.y * panScale);
            }

            // Scroll wheel zoom-to-cursor
            float scroll = Input.mouseScrollDelta.y;
            if (!overUI && Mathf.Abs(scroll) > 0.001f)
            {
                float oldDist = _desiredDistance;
                float factor = Mathf.Pow(1f - zoomSpeed, scroll);
                float newDist = Mathf.Clamp(oldDist * factor, minDistance, maxDistance);

                if (_cam != null && Mathf.Abs(newDist - oldDist) > 0.001f)
                {
                    Ray ray = _cam.ScreenPointToRay(Input.mousePosition);
                    if (_groundPlane.Raycast(ray, out float enter) && enter > 0f && enter < 20000f)
                    {
                        Vector3 hitPoint = ray.GetPoint(enter);
                        float zoomRatio = 1f - (newDist / oldDist);
                        Vector3 shift = (hitPoint - _desiredTarget) * zoomRatio;
                        shift.y = 0f;
                        _desiredTarget += shift;
                    }
                }

                _desiredDistance = newDist;
            }

            // Arrow keys / WASD pan
            float moveX = 0f;
            float moveZ = 0f;
            if (Input.GetKey(KeyCode.RightArrow) || Input.GetKey(KeyCode.D)) moveX += 1f;
            if (Input.GetKey(KeyCode.LeftArrow) || Input.GetKey(KeyCode.A)) moveX -= 1f;
            if (Input.GetKey(KeyCode.UpArrow) || Input.GetKey(KeyCode.W)) moveZ += 1f;
            if (Input.GetKey(KeyCode.DownArrow) || Input.GetKey(KeyCode.S)) moveZ -= 1f;

            if (Mathf.Abs(moveX) > 0.01f || Mathf.Abs(moveZ) > 0.01f)
            {
                Vector3 fwd = transform.forward;
                fwd.y = 0f;
                if (fwd.sqrMagnitude < 0.0001f) fwd = Vector3.forward;
                fwd.Normalize();
                Vector3 right = Vector3.Cross(Vector3.up, fwd).normalized;

                float speed = Mathf.Max(30f, _desiredDistance * 0.75f);
                Vector3 move = (right * moveX + fwd * moveZ).normalized * (speed * Time.unscaledDeltaTime);
                _desiredTarget += move;
            }
        }

        private void ApplyOrbitTransform()
        {
            float t = 1f - Mathf.Exp(-damping * Time.unscaledDeltaTime);
            _target = Vector3.Lerp(_target, _desiredTarget, t);
            _distance = Mathf.Lerp(_distance, _desiredDistance, t);
            _yawDeg = Mathf.LerpAngle(_yawDeg, _desiredYawDeg, t);
            _pitchDeg = Mathf.Lerp(_pitchDeg, _desiredPitchDeg, t);

            ApplyOrbitTransformImmediate();
        }

        private void ApplyOrbitTransformImmediate()
        {
            float pitchRad = _pitchDeg * Mathf.Deg2Rad;
            float yawRad = _yawDeg * Mathf.Deg2Rad;

            float horiz = Mathf.Cos(pitchRad) * _distance;
            Vector3 offset = new Vector3(
                Mathf.Sin(yawRad) * horiz,
                Mathf.Sin(pitchRad) * _distance,
                Mathf.Cos(yawRad) * horiz
            );

            Vector3 camPos = _target + offset;
            if (camPos.y < minCameraY)
                camPos.y = minCameraY;

            transform.position = camPos;
            transform.LookAt(_target);
        }

        private void UpdateFirstPerson()
        {
            bool overUI = EventSystem.current != null && EventSystem.current.IsPointerOverGameObject();

            // Mouse look while holding right or left mouse button (keeps sidebar UI clickable)
            if ((Input.GetMouseButtonDown(1) || Input.GetMouseButtonDown(0)) && !overUI)
            {
                _orbitDragging = true;
                _lastMousePos = Input.mousePosition;
            }
            else if (!Input.GetMouseButton(1) && !Input.GetMouseButton(0))
            {
                _orbitDragging = false;
            }

            if (_orbitDragging)
            {
                Vector3 delta = Input.mousePosition - _lastMousePos;
                _lastMousePos = Input.mousePosition;
                _fpYaw += delta.x * lookSensitivity;
                _fpPitch = Mathf.Clamp(_fpPitch - delta.y * lookSensitivity, -65f, 75f);
            }

            float moveX = 0f;
            float moveZ = 0f;
            if (Input.GetKey(KeyCode.D) || Input.GetKey(KeyCode.RightArrow)) moveX += 1f;
            if (Input.GetKey(KeyCode.A) || Input.GetKey(KeyCode.LeftArrow)) moveX -= 1f;
            if (Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow)) moveZ += 1f;
            if (Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow)) moveZ -= 1f;

            float speed = (Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift)) ? sprintSpeed : walkSpeed;
            Quaternion yawRot = Quaternion.Euler(0f, _fpYaw, 0f);
            Vector3 fwd = yawRot * Vector3.forward;
            Vector3 right = yawRot * Vector3.right;

            Vector3 dir = fwd * moveZ + right * moveX;
            if (dir.sqrMagnitude > 1f) dir.Normalize();

            _fpPos += dir * (speed * Time.unscaledDeltaTime);
            _fpPos.y = walkHeight;

            float margin = CityGrid.SeaMargin * GridConfig.CellSize;
            _fpPos.x = Mathf.Clamp(_fpPos.x, -margin, GridConfig.MapWidth + margin);
            _fpPos.z = Mathf.Clamp(_fpPos.z, -margin, GridConfig.MapHeight + margin);

            transform.position = _fpPos;
            transform.rotation = Quaternion.Euler(_fpPitch, _fpYaw, 0f);
        }

        private static bool TryGetObjectBounds(GameObject go, out Bounds bounds)
        {
            Renderer[] renderers = go.GetComponentsInChildren<Renderer>(false);
            bool hasAny = false;
            bounds = new Bounds(go.transform.position, Vector3.zero);
            for (int i = 0; i < renderers.Length; i++)
            {
                if (!renderers[i].enabled) continue;
                if (!hasAny)
                {
                    bounds = renderers[i].bounds;
                    hasAny = true;
                }
                else
                {
                    bounds.Encapsulate(renderers[i].bounds);
                }
            }
            return hasAny;
        }
    }
}
