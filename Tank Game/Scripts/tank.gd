extends CharacterBody3D

signal destroyed(victim, attacker)

const MOVE_SPEED := 7.0
const MAX_HEALTH := 100
const FIRE_DELAY := 0.65
const RESPAWN_DELAY := 3.0

var tank_name := ""
var is_player := false
var color := Color.WHITE
var cosmetic := 0
var health := MAX_HEALTH
var score := 0
var alive := true
var cooldown := 0.0
var respawn_time := 0.0
var aim_direction := Vector3.FORWARD
var move_input := Vector2.ZERO
var aim_input := Vector2.ZERO
var wants_fire := false
var game: Node3D
var turret: Node3D
var body_visual: Node3D
var collision: CollisionShape3D
var ai_rethink := 0.0
var ai_move := Vector2.ZERO
var last_attacker: CharacterBody3D

func setup(p_name: String, p_color: Color, player: bool, p_cosmetic: int, owner_game: Node3D) -> void:
    tank_name = p_name
    color = p_color
    is_player = player
    cosmetic = p_cosmetic
    game = owner_game

func _ready() -> void:
    collision_layer = 2
    collision_mask = 3
    collision = CollisionShape3D.new()
    var shape := BoxShape3D.new()
    shape.size = Vector3(1.7, 1.2, 2.0)
    collision.shape = shape
    collision.position.y = 0.65
    add_child(collision)
    body_visual = Node3D.new()
    add_child(body_visual)
    _box(body_visual, Vector3(1.65, 0.65, 2.0), Vector3(0, 0.5, 0), color)
    _box(body_visual, Vector3(0.35, 0.42, 2.1), Vector3(-0.88, 0.35, 0), Color(0.12, 0.15, 0.18))
    _box(body_visual, Vector3(0.35, 0.42, 2.1), Vector3(0.88, 0.35, 0), Color(0.12, 0.15, 0.18))
    turret = Node3D.new()
    turret.position.y = 1.05
    add_child(turret)
    _box(turret, Vector3(1.15, 0.5, 1.15), Vector3.ZERO, color.lightened(0.15))
    _box(turret, Vector3(0.25, 0.25, 1.35), Vector3(0, 0, -0.95), Color(0.22, 0.25, 0.3))
    if cosmetic == 1:
        _box(turret, Vector3(0.8, 0.18, 0.8), Vector3(0, 0.35, 0), Color(1.0, 0.78, 0.15))
    elif cosmetic == 2:
        _box(turret, Vector3(0.15, 0.85, 0.15), Vector3(0.35, 0.65, 0.35), Color(0.95, 0.95, 0.95))
        _box(turret, Vector3(0.55, 0.35, 0.08), Vector3(0.08, 0.9, 0.35), Color(1.0, 0.3, 0.25))

func _box(parent: Node3D, size: Vector3, pos: Vector3, tint: Color) -> void:
    var mesh_instance := MeshInstance3D.new()
    var mesh := BoxMesh.new()
    mesh.size = size
    mesh_instance.mesh = mesh
    var mat := StandardMaterial3D.new()
    mat.albedo_color = tint
    mat.roughness = 0.8
    mesh_instance.material_override = mat
    mesh_instance.position = pos
    parent.add_child(mesh_instance)

func _physics_process(delta: float) -> void:
    if not game.match_active:
        return
    if not alive:
        respawn_time -= delta
        if respawn_time <= 0.0:
            _respawn()
        return
    cooldown = maxf(0.0, cooldown - delta)
    if not is_player:
        _update_ai(delta)
    var direction := Vector3(move_input.x, 0, move_input.y).limit_length()
    velocity = direction * MOVE_SPEED
    move_and_slide()
    if direction.length_squared() > 0.02:
        body_visual.rotation.y = lerp_angle(body_visual.rotation.y, atan2(-direction.x, -direction.z), delta * 9.0)
    if aim_input.length_squared() > 0.04:
        aim_direction = Vector3(aim_input.x, 0, aim_input.y).normalized()
    turret.rotation.y = atan2(-aim_direction.x, -aim_direction.z)
    if wants_fire and cooldown <= 0.0:
        cooldown = FIRE_DELAY
        game.fire_shell(self, global_position + Vector3.UP * 1.1 + aim_direction * 1.65, aim_direction)

func _update_ai(delta: float) -> void:
    ai_rethink -= delta
    var target: CharacterBody3D = game.nearest_enemy(self)
    if not is_instance_valid(target):
        move_input = Vector2.ZERO
        wants_fire = false
        return
    var offset: Vector3 = target.global_position - global_position
    aim_input = Vector2(offset.x, offset.z).normalized()
    wants_fire = offset.length() < 22.0
    if ai_rethink <= 0.0:
        ai_rethink = randf_range(0.7, 1.5)
        var pickup: Node3D = game.nearest_pickup(self)
        if is_instance_valid(pickup) and randf() < 0.45:
            var pickup_offset: Vector3 = pickup.global_position - global_position
            ai_move = Vector2(pickup_offset.x, pickup_offset.z).normalized()
        else:
            var tangent: Vector2 = Vector2(-aim_input.y, aim_input.x) * (-1.0 if randf() < 0.5 else 1.0)
            ai_move = (tangent + aim_input * (0.65 if offset.length() > 10 else -0.45)).normalized()
    move_input = ai_move
    if get_slide_collision_count() > 0:
        ai_rethink = 0.0

func take_hit(attacker: CharacterBody3D) -> void:
    if not alive:
        return
    health -= 34
    last_attacker = attacker
    if health <= 0:
        alive = false
        visible = false
        collision.set_deferred("disabled", true)
        respawn_time = RESPAWN_DELAY
        destroyed.emit(self, attacker)

func _respawn() -> void:
    global_position = game.choose_spawn(self)
    health = MAX_HEALTH
    alive = true
    visible = true
    collision.set_deferred("disabled", false)
    velocity = Vector3.ZERO
    last_attacker = null