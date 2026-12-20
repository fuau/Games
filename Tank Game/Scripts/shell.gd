extends Node3D

var direction := Vector3.FORWARD
var shooter: CharacterBody3D
var lifetime := 2.5
const SPEED := 25.0

func _ready() -> void:
    var visual := MeshInstance3D.new()
    var sphere := SphereMesh.new()
    sphere.radius = 0.2
    sphere.height = 0.4
    visual.mesh = sphere
    var material := StandardMaterial3D.new()
    material.albedo_color = Color(1, 0.75, 0.15)
    material.emission_enabled = true
    material.emission = Color(1, 0.4, 0.05)
    visual.material_override = material
    add_child(visual)

func _physics_process(delta: float) -> void:
    if not get_parent().match_active:
        queue_free()
        return
    lifetime -= delta
    if lifetime <= 0:
        queue_free()
        return
    var end := global_position + direction * SPEED * delta
    var query := PhysicsRayQueryParameters3D.create(global_position, end, 3)
    if is_instance_valid(shooter):
        query.exclude = [shooter.get_rid()]
    var hit := get_world_3d().direct_space_state.intersect_ray(query)
    if not hit.is_empty():
        if hit.collider.has_method("take_hit"):
            hit.collider.take_hit(shooter)
        queue_free()
    else:
        global_position = end