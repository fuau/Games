extends Node3D

const Tank = preload("res://scripts/tank.gd")
const Shell = preload("res://scripts/shell.gd")
const Stick = preload("res://scripts/stick.gd")
const MATCH_SECONDS := 150.0
const SPAWNS := [
    Vector3(-16, 0, -14), Vector3(16, 0, 14), Vector3(-16, 0, 14),
    Vector3(16, 0, -14), Vector3(0, 0, -17), Vector3(0, 0, 17)
]
const PICKUP_POSITIONS := [
    Vector3(-14, 0, -7), Vector3(14, 0, 7), Vector3(-14, 0, 7),
    Vector3(14, 0, -7), Vector3(0, 0, 0), Vector3(-7, 0, 14),
    Vector3(7, 0, -14), Vector3(-7, 0, -14), Vector3(7, 0, 14)
]

var match_active := false
var time_left := MATCH_SECONDS
var tanks: Array[CharacterBody3D] = []
var pickups: Array[Node3D] = []
var pickup_timer := 0.0
var player: CharacterBody3D
var camera: Camera3D
var hud: Label
var menu: PanelContainer
var menu_title: Label
var cosmetic_choice: OptionButton
var start_button: Button
var move_stick: Control
var aim_stick: Control
var fire_button: Button
var firing := false
var has_started := false

func _ready() -> void:
    randomize()
    _build_arena()
    _build_ui()

func _build_arena() -> void:
    var environment := WorldEnvironment.new()
    var env := Environment.new()
    env.background_mode = Environment.BG_COLOR
    env.background_color = Color(0.52, 0.75, 0.86)
    env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    env.ambient_light_color = Color(0.76, 0.85, 0.94)
    env.ambient_light_energy = 0.8
    environment.environment = env
    add_child(environment)
    var sun := DirectionalLight3D.new()
    sun.rotation_degrees = Vector3(-55, -35, 0)
    sun.light_energy = 1.1
    add_child(sun)
    _static_box(Vector3(160, 1, 160), Vector3(0, -0.5, 0), Color(0.32, 0.58, 0.42))
    _static_box(Vector3(46, 2, 1), Vector3(0, 1, -21), Color(0.26, 0.34, 0.38))
    _static_box(Vector3(46, 2, 1), Vector3(0, 1, 21), Color(0.26, 0.34, 0.38))
    _static_box(Vector3(1, 2, 42), Vector3(-23, 1, 0), Color(0.26, 0.34, 0.38))
    _static_box(Vector3(1, 2, 42), Vector3(23, 1, 0), Color(0.26, 0.34, 0.38))
    for pos in [Vector3(-8, 1, -7), Vector3(8, 1, 7), Vector3(-8, 1, 7), Vector3(8, 1, -7)]:
        _static_box(Vector3(3.0, 2.0, 3.0), pos, Color(0.56, 0.45, 0.32))
    camera = Camera3D.new()
    add_child(camera)
    camera.position = Vector3(0, 18, 16)
    camera.look_at(Vector3.ZERO)
    camera.fov = 58
    camera.current = true

func _static_box(size: Vector3, pos: Vector3, tint: Color) -> void:
    var body := StaticBody3D.new()
    body.position = pos
    body.collision_layer = 1
    body.collision_mask = 0
    var shape := CollisionShape3D.new()
    var box := BoxShape3D.new()
    box.size = size
    shape.shape = box
    body.add_child(shape)
    var visual := MeshInstance3D.new()
    var mesh := BoxMesh.new()
    mesh.size = size
    visual.mesh = mesh
    var mat := StandardMaterial3D.new()
    mat.albedo_color = tint
    visual.material_override = mat
    body.add_child(visual)
    add_child(body)

func _build_ui() -> void:
    var layer := CanvasLayer.new()
    add_child(layer)
    hud = Label.new()
    hud.position = Vector2(18, 12)
    hud.add_theme_font_size_override("font_size", 23)
    hud.add_theme_color_override("font_outline_color", Color.BLACK)
    hud.add_theme_constant_override("outline_size", 5)
    layer.add_child(hud)
    move_stick = Stick.new()
    move_stick.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
    move_stick.position = Vector2(20, -190)
    move_stick.size = Vector2(160, 160)
    layer.add_child(move_stick)
    aim_stick = Stick.new()
    aim_stick.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
    aim_stick.position = Vector2(-370, -190)
    aim_stick.size = Vector2(160, 160)
    layer.add_child(aim_stick)
    fire_button = Button.new()
    fire_button.text = "FIRE"
    fire_button.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
    fire_button.position = Vector2(-175, -165)
    fire_button.size = Vector2(135, 120)
    fire_button.add_theme_font_size_override("font_size", 24)
    fire_button.button_down.connect(func(): firing = true)
    fire_button.button_up.connect(func(): firing = false)
    layer.add_child(fire_button)
    _set_controls_visible(false)
    menu = PanelContainer.new()
    menu.set_anchors_preset(Control.PRESET_CENTER)
    menu.position = Vector2(-270, -230)
    menu.size = Vector2(540, 460)
    layer.add_child(menu)
    var content := VBoxContainer.new()
    content.add_theme_constant_override("separation", 14)
    menu.add_child(content)
    menu_title = Label.new()
    menu_title.text = "TANK ARENA"
    menu_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    menu_title.add_theme_font_size_override("font_size", 32)
    content.add_child(menu_title)
    var description := Label.new()
    description.text = "Free-for-all vs 4 AI tanks\nScore: +1 collectible, +3 elimination\nMost points after 2:30 wins!"
    description.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    content.add_child(description)
    var instructions := Label.new()
    instructions.text = "Desktop: WASD / arrows to move, mouse to aim,\nleft click or Space to fire.\nMobile: left stick moves, right stick aims, FIRE shoots."
    instructions.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    content.add_child(instructions)
    var choice_label := Label.new()
    choice_label.text = "Choose your cosmetic turret:"
    choice_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    content.add_child(choice_label)
    cosmetic_choice = OptionButton.new()
    cosmetic_choice.add_item("Classic")
    cosmetic_choice.add_item("Gold top")
    cosmetic_choice.add_item("Flag")
    content.add_child(cosmetic_choice)
    start_button = Button.new()
    start_button.text = "START BATTLE"
    start_button.custom_minimum_size.y = 56
    start_button.pressed.connect(_start_match)
    content.add_child(start_button)

func _set_controls_visible(show_controls: bool) -> void:
    move_stick.visible = show_controls
    aim_stick.visible = show_controls
    fire_button.visible = show_controls
    if not show_controls:
        firing = false

func _start_match() -> void:
    if has_started:
        get_tree().reload_current_scene()
        return
    has_started = true
    menu.visible = false
    _set_controls_visible(true)
    var colors := [Color(0.18, 0.55, 0.96), Color(0.95, 0.29, 0.25), Color(0.95, 0.7, 0.12), Color(0.68, 0.35, 0.86), Color(0.1, 0.8, 0.68)]
    for i in range(5):
        var tank := Tank.new()
        tank.setup("YOU" if i == 0 else "BOT %d" % i, colors[i], i == 0, cosmetic_choice.selected if i == 0 else i % 3, self)
        tank.position = SPAWNS[i]
        add_child(tank)
        tank.destroyed.connect(_on_tank_destroyed)
        tanks.append(tank)
        if i == 0:
            player = tank
    for pos in PICKUP_POSITIONS:
        _create_pickup(pos)
    match_active = true

func _physics_process(delta: float) -> void:
    if not match_active:
        return
    time_left = maxf(0.0, time_left - delta)
    if time_left <= 0.0:
        _end_match()
        return
    _update_player_input()
    camera.global_position = camera.global_position.lerp(player.global_position + Vector3(0, 18, 16), minf(delta * 5, 1))
    camera.look_at(player.global_position)
    for pickup in pickups.duplicate():
        pickup.rotate_y(delta * 2.0)
        for tank in tanks:
            if tank.alive and tank.global_position.distance_to(pickup.global_position) < 1.5:
                tank.score += 1
                pickups.erase(pickup)
                pickup.queue_free()
                break
    pickup_timer -= delta
    if pickup_timer <= 0:
        pickup_timer = 4.0
        _refill_pickups()
    _update_hud()

func _update_player_input() -> void:
    var keyboard := Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
    var wasd := Vector2(
        float(Input.is_key_pressed(KEY_D)) - float(Input.is_key_pressed(KEY_A)),
        float(Input.is_key_pressed(KEY_S)) - float(Input.is_key_pressed(KEY_W))
    )
    player.move_input = (keyboard + wasd + move_stick.value).limit_length()
    if aim_stick.value.length_squared() > 0.04:
        player.aim_input = aim_stick.value
    elif not DisplayServer.is_touchscreen_available():
        var mouse := get_viewport().get_mouse_position()
        var origin := camera.project_ray_origin(mouse)
        var ray := camera.project_ray_normal(mouse)
        if absf(ray.y) > 0.001:
            var hit := origin + ray * (-origin.y / ray.y)
            var difference: Vector3 = hit - player.global_position
            player.aim_input = Vector2(difference.x, difference.z).normalized()
    var mouse_fire := not DisplayServer.is_touchscreen_available() and Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT)
    player.wants_fire = firing or mouse_fire or Input.is_key_pressed(KEY_SPACE)

func fire_shell(shooter: CharacterBody3D, position_3d: Vector3, direction: Vector3) -> void:
    var shell := Shell.new()
    shell.shooter = shooter
    shell.direction = direction
    shell.position = position_3d
    add_child(shell)

func nearest_enemy(source: CharacterBody3D) -> CharacterBody3D:
    var nearest: CharacterBody3D
    var best := INF
    for tank in tanks:
        if tank != source and tank.alive:
            var distance := source.global_position.distance_squared_to(tank.global_position)
            if distance < best:
                best = distance
                nearest = tank
    return nearest

func nearest_pickup(source: CharacterBody3D) -> Node3D:
    var nearest: Node3D
    var best := INF
    for pickup in pickups:
        var distance := source.global_position.distance_squared_to(pickup.global_position)
        if distance < best:
            best = distance
            nearest = pickup
    return nearest

func choose_spawn(source: CharacterBody3D) -> Vector3:
    var best := SPAWNS[0]
    var best_distance := -1.0
    for candidate in SPAWNS:
        var nearest := INF
        for tank in tanks:
            if tank != source and tank.alive:
                nearest = minf(nearest, candidate.distance_squared_to(tank.global_position))
        if nearest > best_distance:
            best = candidate
            best_distance = nearest
    return best

func _on_tank_destroyed(victim: CharacterBody3D, attacker: CharacterBody3D) -> void:
    if is_instance_valid(attacker) and attacker != victim:
        attacker.score += 3

func _create_pickup(pos: Vector3) -> void:
    var pickup := Node3D.new()
    pickup.position = pos + Vector3.UP * 0.6
    var visual := MeshInstance3D.new()
    var mesh := CylinderMesh.new()
    mesh.top_radius = 0.5
    mesh.bottom_radius = 0.5
    mesh.height = 0.2
    visual.mesh = mesh
    visual.rotation_degrees.x = 90
    var mat := StandardMaterial3D.new()
    mat.albedo_color = Color(1.0, 0.83, 0.15)
    mat.emission_enabled = true
    mat.emission = Color(0.5, 0.25, 0.0)
    visual.material_override = mat
    pickup.add_child(visual)
    add_child(pickup)
    pickups.append(pickup)

func _refill_pickups() -> void:
    for pos in PICKUP_POSITIONS:
        var occupied := false
        for pickup in pickups:
            if Vector2(pickup.position.x, pickup.position.z).distance_to(Vector2(pos.x, pos.z)) < 1:
                occupied = true
                break
        if not occupied:
            _create_pickup(pos)
            return

func _update_hud() -> void:
    var seconds := ceili(time_left)
    var status := "HP: %d" % player.health if player.alive else "RESPAWNING..."
    var ranking: Array[CharacterBody3D] = tanks.duplicate()
    ranking.sort_custom(func(a, b): return a.score > b.score)
    var standings := ""
    for tank in ranking:
        standings += "%s %d   " % [tank.tank_name, tank.score]
    hud.text = "%02d:%02d   %s   SCORE: %d\n%s" % [seconds / 60, seconds % 60, status, player.score, standings]

func _end_match() -> void:
    match_active = false
    _set_controls_visible(false)
    var ranking: Array[CharacterBody3D] = tanks.duplicate()
    ranking.sort_custom(func(a, b): return a.score > b.score)
    var results := "MATCH OVER\n"
    for tank in ranking:
        results += "\n%s: %d" % [tank.tank_name, tank.score]
    menu_title.text = results
    start_button.text = "PLAY AGAIN"
    menu.visible = true