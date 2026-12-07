# SPDX-License-Identifier: Apache-2.0
# Compatibility with the retired OpenWrt alist package name.
include $(TOPDIR)/rules.mk
PKG_NAME:=nuci-app-alist
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
include $(INCLUDE_DIR)/package.mk

define Package/nuci-app-alist
  SECTION:=nuci
  CATEGORY:=NuCI
  SUBMENU:=Applications
  TITLE:=NuCI AList compatibility package (OpenList)
  DEPENDS:=+nuci-app-openlist
  PKGARCH:=all
endef

define Package/nuci-app-alist/description
  AList was replaced by OpenList in OpenWrt 25.12. Install its NuCI interface
  through this compatibility name. The backend migrates existing AList data.
endef

define Build/Compile
endef

define Package/nuci-app-alist/install
	true
endef

$(eval $(call BuildPackage,nuci-app-alist))
