using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AspNetLearning.Data.Migrations
{
    public partial class AddChatRooms : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Room",
                table: "chat_messages",
                type: "character varying(24)",
                maxLength: 24,
                nullable: false,
                defaultValue: "lobby");

            migrationBuilder.CreateIndex(
                name: "IX_chat_messages_Room_Id",
                table: "chat_messages",
                columns: new[] { "Room", "Id" });
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(name: "IX_chat_messages_Room_Id", table: "chat_messages");
            migrationBuilder.DropColumn(name: "Room", table: "chat_messages");
        }
    }
}
